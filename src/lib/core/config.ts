export const CORE_CONFIG = {
  // Skeleton
  SKELETON_MAX_TOKENS: 4000,

  // Masker
  ENTROPY_THRESHOLD: 4.5,
  MIN_SECRET_LENGTH: 16,
  PII_PATTERNS: {
    phone: /\b\+?\d[\d\s\-()]{9,14}\d\b/g,
    card: /\b\d{16}\b|\b\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}\b/g,
    passport: /\b\d{4}\s?\d{6}\b/g,
  },

  // Injection
  INJECTION_PATTERNS: [
    /запусти/i,
    /выполни/i,
    /ignore (all )?previous/i,
    /system prompt/i,
    /you are now/i,
    /забудь инструкции/i,
  ],

  // Context
  CACHE_PREFIX_MAX_TOKENS: 8000,
} as const;