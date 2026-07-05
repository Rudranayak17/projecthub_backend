package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
	"github.com/redis/go-redis/v9"
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		allowed := os.Getenv("CORS_ORIGIN")
		if allowed == "" {
			allowed = "http://localhost:5173"
		}
		return origin == "" || origin == allowed
	},
}

type Hub struct {
	clients    map[string]map[*websocket.Conn]bool
	register   chan *Client
	unregister chan *Client
	broadcast  chan BroadcastEvent
	mu         sync.RWMutex
}

type Client struct {
	conn   *websocket.Conn
	userID string
	rooms  map[string]bool
}

type BroadcastEvent struct {
	Room    string
	Payload []byte
}

type WSMessage struct {
	Type           string          `json:"type"`
	ConversationID string          `json:"conversation_id,omitempty"`
	Text           string          `json:"text,omitempty"`
	Message        json.RawMessage `json:"message,omitempty"`
}

func main() {
	port := getenv("PORT", "3002")
	redisURL := getenv("REDIS_URL", "redis://localhost:6379")
	jwtSecret := getenv("JWT_SECRET", "dev-secret-change-in-production")

	opt, err := redis.ParseURL(redisURL)
	if err != nil {
		log.Fatal(err)
	}
	rdb := redis.NewClient(opt)
	ctx := context.Background()

	if err := rdb.Ping(ctx).Err(); err != nil {
		log.Fatal("Redis connection failed:", err)
	}

	hub := &Hub{
		clients:    make(map[string]map[*websocket.Conn]bool),
		register:   make(chan *Client),
		unregister: make(chan *Client),
		broadcast:  make(chan BroadcastEvent, 256),
	}

	go hub.run()
	go subscribeRedis(ctx, rdb, hub)

	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"chat-service"}`))
	})
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		handleWS(w, r, hub, jwtSecret)
	})

	log.Printf("Chat service running on http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}

func handleWS(w http.ResponseWriter, r *http.Request, hub *Hub, jwtSecret string) {
	token := r.URL.Query().Get("token")
	if token == "" {
		auth := r.Header.Get("Authorization")
		if strings.HasPrefix(auth, "Bearer ") {
			token = strings.TrimPrefix(auth, "Bearer ")
		}
	}
	if token == "" {
		http.Error(w, "missing token", http.StatusUnauthorized)
		return
	}

	userID, err := parseToken(token, jwtSecret)
	if err != nil {
		http.Error(w, "invalid token", http.StatusUnauthorized)
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Println("upgrade error:", err)
		return
	}

	client := &Client{conn: conn, userID: userID, rooms: make(map[string]bool)}
	hub.register <- client

	go func() {
		defer func() {
			hub.unregister <- client
			conn.Close()
		}()

		conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		conn.SetPongHandler(func(string) error {
			conn.SetReadDeadline(time.Now().Add(60 * time.Second))
			return nil
		})

		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				break
			}

			var msg WSMessage
			if err := json.Unmarshal(data, &msg); err != nil {
				continue
			}

			switch msg.Type {
			case "join":
				if msg.ConversationID != "" {
					room := "chat:" + msg.ConversationID
					client.rooms[room] = true
					hub.addToRoom(room, conn)
				}
			case "typing":
				if msg.ConversationID != "" {
					payload, _ := json.Marshal(map[string]interface{}{
						"type":            "typing",
						"conversation_id": msg.ConversationID,
						"user_id":         userID,
					})
					hub.broadcastToRoom("chat:"+msg.ConversationID, payload, conn)
				}
			case "ping":
				_ = conn.WriteJSON(map[string]string{"type": "pong"})
			}
		}
	}()

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		if err := conn.WriteMessage(websocket.PingMessage, nil); err != nil {
			break
		}
	}
}

func (h *Hub) run() {
	for {
		select {
		case client := <-h.register:
			h.mu.Lock()
			if h.clients[client.userID] == nil {
				h.clients[client.userID] = make(map[*websocket.Conn]bool)
			}
			h.clients[client.userID][client.conn] = true
			h.mu.Unlock()
			_ = client.conn.WriteJSON(map[string]string{"type": "connected", "user_id": client.userID})

		case client := <-h.unregister:
			h.mu.Lock()
			if conns, ok := h.clients[client.userID]; ok {
				delete(conns, client.conn)
				if len(conns) == 0 {
					delete(h.clients, client.userID)
				}
			}
			for room := range client.rooms {
				if conns, ok := h.clients[room]; ok {
					delete(conns, client.conn)
				}
			}
			h.mu.Unlock()

		case event := <-h.broadcast:
			h.deliverToRoom(event.Room, event.Payload, nil)
		}
	}
}

func (h *Hub) addToRoom(room string, conn *websocket.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.clients[room] == nil {
		h.clients[room] = make(map[*websocket.Conn]bool)
	}
	h.clients[room][conn] = true
}

func (h *Hub) broadcastToRoom(room string, payload []byte, exclude *websocket.Conn) {
	h.deliverToRoom(room, payload, exclude)
}

func (h *Hub) deliverToRoom(room string, payload []byte, exclude *websocket.Conn) {
	h.mu.RLock()
	conns := h.clients[room]
	h.mu.RUnlock()

	for conn := range conns {
		if exclude != nil && conn == exclude {
			continue
		}
		if err := conn.WriteMessage(websocket.TextMessage, payload); err != nil {
			conn.Close()
			h.mu.Lock()
			delete(conns, conn)
			h.mu.Unlock()
		}
	}
}

func subscribeRedis(ctx context.Context, rdb *redis.Client, hub *Hub) {
	pubsub := rdb.PSubscribe(ctx, "chat:*")
	defer pubsub.Close()

	ch := pubsub.Channel()
	for msg := range ch {
		hub.broadcast <- BroadcastEvent{
			Room:    msg.Channel,
			Payload: []byte(msg.Payload),
		}
	}
}

func parseToken(token, secret string) (string, error) {
	parsed, err := jwt.Parse(token, func(t *jwt.Token) (interface{}, error) {
		return []byte(secret), nil
	})
	if err != nil || !parsed.Valid {
		return "", err
	}
	claims, ok := parsed.Claims.(jwt.MapClaims)
	if !ok {
		return "", jwt.ErrTokenInvalidClaims
	}
	sub, ok := claims["sub"].(string)
	if !ok {
		return "", jwt.ErrTokenInvalidClaims
	}
	return sub, nil
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}