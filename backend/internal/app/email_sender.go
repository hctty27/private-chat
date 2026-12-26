package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/mail"
	"strings"
	"time"
)

const resendEmailEndpoint = "https://api.resend.com/emails"

var emailNotifyHTTPClient = &http.Client{Timeout: 10 * time.Second}

type notificationEmail struct {
	Subject string
	Text    string
	HTML    string
}

type resendEmailRequest struct {
	From    string   `json:"from"`
	To      []string `json:"to"`
	Subject string   `json:"subject"`
	HTML    string   `json:"html"`
	Text    string   `json:"text"`
}

// A definite provider rejection is distinguished from an ambiguous timeout.
type emailRejected struct{ status int }

func (e emailRejected) Error() string { return fmt.Sprintf("resend rejected request: %d", e.status) }

// Keep the verified sender address. The old application name is replaced by a
// stable, descriptive display name; custom operator-supplied names are preserved.
func notificationSender(raw string) (string, error) {
	addr, err := mail.ParseAddress(strings.TrimSpace(raw))
	if err != nil {
		return "", err
	}
	name := strings.ToLower(strings.Join(strings.Fields(addr.Name), " "))
	if name == "" || name == "private chat" || name == "privatechat" || name == "private-chat" {
		addr.Name = "Daily Brief"
		return addr.String(), nil
	}
	return strings.TrimSpace(raw), nil
}

func sendNotificationEmail(ctx context.Context, client *http.Client, endpoint, apiKey, from, to, idempotencyKey string, content notificationEmail) error {
	apiKey, from = strings.TrimSpace(apiKey), strings.TrimSpace(from)
	if apiKey == "" {
		return emailRejected{status: 400}
	}
	from, err := notificationSender(from)
	if err != nil {
		return emailRejected{status: 400}
	}
	parsedTo, err := mail.ParseAddress(to)
	if err != nil {
		return emailRejected{status: 400}
	}
	payload, err := json.Marshal(resendEmailRequest{
		From: from, To: []string{parsedTo.Address}, Subject: content.Subject, HTML: content.HTML, Text: content.Text,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", idempotencyKey)
	if client == nil {
		client = emailNotifyHTTPClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 && resp.StatusCode < 500 && resp.StatusCode != 408 {
		return emailRejected{status: resp.StatusCode}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("resend returned status %d", resp.StatusCode)
	}
	return nil
}
