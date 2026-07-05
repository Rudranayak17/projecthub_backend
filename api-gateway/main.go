package main

import (
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
)

func main() {
	port := getenv("PORT", "8080")
	coreAPIURL := getenv("CORE_API_URL", "http://localhost:3001")
	chatURL := getenv("CHAT_SERVICE_URL", "http://localhost:3002")
	corsOrigin := getenv("CORS_ORIGIN", "http://localhost:5173")

	coreTarget, err := url.Parse(coreAPIURL)
	if err != nil {
		log.Fatal(err)
	}
	chatTarget, err := url.Parse(chatURL)
	if err != nil {
		log.Fatal(err)
	}

	coreProxy := httputil.NewSingleHostReverseProxy(coreTarget)
	chatProxy := httputil.NewSingleHostReverseProxy(chatTarget)

	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"api-gateway"}`))
	})

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		withCORS(w, r, corsOrigin)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		coreProxy.ServeHTTP(w, r)
	})

	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		withCORS(w, r, corsOrigin)
		chatProxy.ServeHTTP(w, r)
	})

	log.Printf("API Gateway running on http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, withCORSMiddleware(mux, corsOrigin)))
}

func withCORSMiddleware(next http.Handler, origin string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		withCORS(w, r, origin)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func withCORS(w http.ResponseWriter, r *http.Request, origin string) {
	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}