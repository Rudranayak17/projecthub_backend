FROM golang:1.22-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o chat-service .

FROM alpine:3.20
WORKDIR /app
COPY --from=builder /app/chat-service .
EXPOSE 3002
CMD ["./chat-service"]