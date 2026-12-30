// Test environment: deterministic secrets, mock Paystack, never live keys.
process.env.NODE_ENV = "test";
process.env.POCKETBASE_URL ??= "http://127.0.0.1:8099";
process.env.POCKETBASE_ADMIN_EMAIL ??= "test@example.com";
process.env.POCKETBASE_ADMIN_PASSWORD ??= "supersecret123";
process.env.SESSION_SECRET ??= "unit-test-session-secret-0123456789abcdef";
process.env.MFA_ENCRYPTION_KEY ??= "unit-test-mfa-key-0123456789abcdef";
process.env.HMAC_FINGERPRINT_KEY ??= "unit-test-fingerprint-key-0123456789abcdef";
process.env.HMAC_FINGERPRINT_KEY_VERSION ??= "1";
process.env.PAYSTACK_SECRET_KEY ??= "sk_test_mock";
process.env.PUBLIC_APP_URL ??= "http://localhost:3000";
