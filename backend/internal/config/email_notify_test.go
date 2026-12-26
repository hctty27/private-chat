package config

import "testing"

func TestEmailNotifyConfiguration(t *testing.T) {
	cfg := Config{JWTSecret: "12345678901234567890123456789012"}
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	cfg.ResendAPIKey = "re_test"
	if err := cfg.Validate(); err == nil {
		t.Fatal("expected incomplete email configuration to fail")
	}
	cfg.ResendFrom = "Updates <notify@example.com>"
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	cfg.ResendAPIKey = ""
	if err := cfg.Validate(); err == nil {
		t.Fatal("expected incomplete email configuration to fail")
	}
}
