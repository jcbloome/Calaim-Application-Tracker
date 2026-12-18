import { NextRequest, NextResponse } from 'next/server';
import { checkIpAndGlobalRateLimit } from '@/lib/api-rate-limit';

type TranslateRequest = {
  texts?: unknown;
  target?: unknown;
  source?: unknown;
};

const PROTECTED_TRANSLATION_TERMS = [
  'Connect CalAIM',
  'CalAIM Application Tracker',
  'California Advancing and Innovating Medi-Cal',
  'California Advancing and Innovating Medi Cal',
  'Connections Care Home Consultants',
  'Social Worker Portal',
  'Admin Portal',
  'Medi-Cal',
  'CalOptima',
  'Caspio',
  'Firebase',
  'Google Drive',
  'Kaiser',
  'Health Net',
  'HNRC',
  'RCFE',
  'ILS',
  'CalAIM',
];

type MaskedTranslationText = {
  masked: string;
  tokens: Array<{ token: string; value: string }>;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskProtectedTerms(value: string): MaskedTranslationText {
  let masked = value;
  const tokens: Array<{ token: string; value: string }> = [];
  let tokenIndex = 0;

  const protectedTermsByLength = [...PROTECTED_TRANSLATION_TERMS].sort(
    (a, b) => b.length - a.length
  );
  protectedTermsByLength.forEach((term) => {
    const matcher = new RegExp(escapeRegExp(term), 'gi');
    masked = masked.replace(matcher, (match) => {
      const token = `__CALAIM_KEEP_${tokenIndex}__`;
      tokenIndex += 1;
      tokens.push({ token, value: match });
      return token;
    });
  });

  return { masked, tokens };
}

function unmaskProtectedTerms(value: string, tokens: Array<{ token: string; value: string }>): string {
  return tokens.reduce((result, tokenInfo) => result.replaceAll(tokenInfo.token, tokenInfo.value), value);
}

const SUPPORTED_LANGUAGES = new Set(['en', 'es']);
// The portal LanguageProvider sends batches of at most 100 short UI strings.
const MAX_TEXTS_PER_REQUEST = 100;
const MAX_CHARS_PER_TEXT = 2000;
const MAX_TOTAL_CHARS = 30000;
const REQUESTS_PER_IP_PER_WINDOW = 120;
const REQUESTS_GLOBAL_PER_WINDOW = 3000;
const RATE_LIMIT_WINDOW_SECONDS = 10 * 60;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as TranslateRequest;
    const texts = Array.isArray(body?.texts)
      ? body.texts.map((value) => String(value ?? '')).filter((value) => value.trim().length > 0)
      : [];
    const target = String(body?.target || '').trim().toLowerCase();
    const source = String(body?.source || 'en').trim().toLowerCase();

    if (!texts.length) {
      return NextResponse.json({ translations: [] });
    }

    if (!SUPPORTED_LANGUAGES.has(target) || !SUPPORTED_LANGUAGES.has(source)) {
      return NextResponse.json({ error: 'Unsupported target language.' }, { status: 400 });
    }

    if (target === 'en') {
      return NextResponse.json({ translations: texts });
    }

    const totalChars = texts.reduce((sum, text) => sum + text.length, 0);
    if (
      texts.length > MAX_TEXTS_PER_REQUEST ||
      totalChars > MAX_TOTAL_CHARS ||
      texts.some((text) => text.length > MAX_CHARS_PER_TEXT)
    ) {
      return NextResponse.json({ error: 'Translation request is too large.' }, { status: 413 });
    }

    const rateLimit = await checkIpAndGlobalRateLimit({
      request,
      bucket: 'translate',
      perIpLimit: REQUESTS_PER_IP_PER_WINDOW,
      globalLimit: REQUESTS_GLOBAL_PER_WINDOW,
      windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    });
    if (!rateLimit.ok) {
      return NextResponse.json(
        { error: 'Too many translation requests. Please try again in a few minutes.' },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
      );
    }

    const apiKey =
      process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY ||
      process.env.GOOGLE_TRANSLATE_API_KEY ||
      process.env.GOOGLE_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: 'Missing Google Translate API key configuration.' },
        { status: 500 }
      );
    }

    const maskedTexts = texts.map((text) => maskProtectedTerms(text));
    const translationInputs = maskedTexts.map((item) => item.masked);

    const response = await fetch(
      `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: translationInputs,
          target,
          source,
          format: 'text',
        }),
        cache: 'no-store',
      }
    );

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json(
        { error: String((payload as any)?.error?.message || 'Translation request failed.') },
        { status: response.status }
      );
    }

    const rawTranslations = Array.isArray((payload as any)?.data?.translations)
      ? (payload as any).data.translations.map((item: any) =>
          String(item?.translatedText ?? '')
        )
      : [];

    const translations = maskedTexts.map((maskedText, index) =>
      unmaskProtectedTerms(rawTranslations[index] ?? maskedText.masked, maskedText.tokens)
    );

    return NextResponse.json({ translations });
  } catch (error: any) {
    return NextResponse.json(
      { error: String(error?.message || 'Unexpected translation server error.') },
      { status: 500 }
    );
  }
}
