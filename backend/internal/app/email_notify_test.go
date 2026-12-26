package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
)

func TestNotificationTemplates(t *testing.T) {
	if len(notificationTemplates) < 10 {
		t.Fatal("too few templates")
	}
	subjects := map[string]bool{}
	for i := range notificationTemplates {
		m := buildNotificationEmail(i)
		if subjects[m.Subject] || m.Text == "" || m.HTML == "" {
			t.Fatalf("invalid template %d", i)
		}
		subjects[m.Subject] = true
		for _, forbidden := range []string{"<a ", "<img", "Private Chat", "Apple", "Microsoft"} {
			if strings.Contains(m.HTML, forbidden) {
				t.Fatalf("unexpected content: %s", forbidden)
			}
		}
	}
}

func TestNotificationAddress(t *testing.T) {
	valid := "name@example.com"
	invalid := "Other <name@example.com>"
	if notificationAddress(&valid) != valid || notificationAddress(&invalid) != "" || notificationAddress(nil) != "" {
		t.Fatal("invalid email handling")
	}
}

func TestEmailNotificationRedisReservation(t *testing.T) {
	r := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: r.Addr()})
	defer client.Close()
	ctx := context.Background()
	keys := notificationRedisKeys(1, "owner@example.com", time.Now())
	n := len(notificationTemplates)
	reserve := func(token string) int {
		t.Helper()
		got, err := reserveEmailNotification.Run(ctx, client, keys, token, 60, 50, 30, n, 0, 0).Int()
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	first := reserve("one")
	if first != 0 || reserve("two") != -1 {
		t.Fatal("cooldown not applied")
	}
	r.FastForward(61 * time.Second)
	second := reserve("three")
	if second < 0 || second == first {
		t.Fatal("template repeated")
	}
	if err := releaseEmailNotification.Run(ctx, client, keys[:1], "wrong").Err(); err != nil {
		t.Fatal(err)
	}
	if reserve("four") != -1 {
		t.Fatal("wrong token released cooldown")
	}
	if err := releaseEmailNotification.Run(ctx, client, keys[:1], "three").Err(); err != nil {
		t.Fatal(err)
	}
	if reserve("five") < 0 {
		t.Fatal("reservation not released")
	}
	r.FastForward(61 * time.Second)
	r.Set(keys[2], "30")
	if reserve("six") != -3 {
		t.Fatal("receiver limit not applied")
	}
	r.Set(keys[2], "0")
	r.Set(keys[1], "50")
	if reserve("seven") != -2 {
		t.Fatal("sender limit not applied")
	}
}

func TestSendNotificationEmail(t *testing.T) {
	var received resendEmailRequest
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.Header.Get("Authorization") != "Bearer re_test" || r.Header.Get("Idempotency-Key") != "test-key" {
			t.Error("incorrect email request")
		}
		if err := json.NewDecoder(r.Body).Decode(&received); err != nil {
			t.Error(err)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	m := buildNotificationEmail(0)
	if err := sendNotificationEmail(context.Background(), server.Client(), server.URL, "re_test", "Updates <notify@example.com>", "owner@example.com", "test-key", m); err != nil {
		t.Fatal(err)
	}
	if received.Subject != m.Subject || len(received.To) != 1 || received.To[0] != "owner@example.com" || received.Text != m.Text || received.HTML != m.HTML {
		t.Fatal("incorrect payload")
	}
}
