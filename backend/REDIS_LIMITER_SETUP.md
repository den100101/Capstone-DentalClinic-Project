# Redis storage for Flask-Limiter

The backend supports shared rate-limit storage through Redis.

## Render configuration

1. Create or select a Redis-compatible service.
2. Copy its private connection URL.
3. In the Render backend service, add an environment variable:
   - Key: `RATELIMIT_STORAGE_URI`
   - Value: the Redis connection URL (use the provider's private/internal URL when available).
4. Redeploy the backend.

The URL can use `redis://` or `rediss://` when TLS is required. The application also accepts `REDIS_URL` as a fallback environment-variable name.

If neither variable is configured, the application retains Flask-Limiter's `memory://` fallback for local development. In-memory limits are not shared between workers and reset when the process restarts, so configure Redis for production.

Existing route limits (10 requests per minute and 50 per day on login) remain unchanged.
