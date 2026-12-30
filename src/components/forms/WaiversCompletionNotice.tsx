import {
  WAIVERS_COMPLETION_NOTICE,
  WAIVERS_COMPLETION_NOTICE_SPANISH,
  WAIVERS_COMPLETION_NOTICE_VIETNAMESE,
} from '@/lib/waivers-completion-notice';

const NOTICE_BY_LANGUAGE = {
  en: WAIVERS_COMPLETION_NOTICE,
  es: WAIVERS_COMPLETION_NOTICE_SPANISH,
  vi: WAIVERS_COMPLETION_NOTICE_VIETNAMESE,
} as const;

export function WaiversCompletionNotice({
  language = 'en',
  variant = 'online',
}: {
  language?: 'en' | 'es' | 'vi';
  variant?: 'online' | 'printable';
}) {
  const notice = NOTICE_BY_LANGUAGE[language];

  if (variant === 'printable') {
    return (
      <div className="mb-6 p-4 bg-amber-50 print:bg-gray-50 border border-amber-200 print:border-gray-400 rounded-lg print:rounded-none">
        <p className="text-sm print:text-xs text-amber-950 print:text-black font-medium">{notice}</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      {notice}
    </div>
  );
}
