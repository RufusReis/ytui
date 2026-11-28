/** Turn yt-dlp's stderr noise into one sentence a person can act on. */
export interface ErrorHelp {
  hint?: string;
  retryable: boolean;
  needsCookies?: boolean;
}

const RULES: Array<{ re: RegExp; help: ErrorHelp }> = [
  {
    re: /sign in to confirm|not a bot|confirm you'?re not a bot|use --cookies|cookies-from-browser/i,
    help: {
      hint: 'YouTube verlangt eine Anmeldung. Mit k Cookies aus dem Browser übernehmen, dann erneut versuchen.',
      retryable: true,
      needsCookies: true,
    },
  },
  {
    re: /age[- ]restricted|confirm your age|inappropriate for some users/i,
    help: {
      hint: 'Altersbeschränkt – mit Cookies aus einem angemeldeten Browser funktioniert es.',
      retryable: true,
      needsCookies: true,
    },
  },
  {
    re: /private video|video is private/i,
    help: { hint: 'Das Video ist privat und nur für eingeladene Konten sichtbar.', retryable: false },
  },
  {
    re: /members-only|join this channel|channel members/i,
    help: { hint: 'Das Video ist nur für Kanal-Mitglieder freigeschaltet.', retryable: false },
  },
  {
    re: /video unavailable|removed by the uploader|has been removed|no longer available/i,
    help: { hint: 'Das Video gibt es nicht mehr (gelöscht oder gesperrt).', retryable: false },
  },
  {
    re: /unsupported url|is not a valid url/i,
    help: { hint: 'Diese Adresse kennt yt-dlp nicht. Link prüfen oder nach einem Titel suchen.', retryable: false },
  },
  {
    re: /requested format is not available|format is not available|no video formats found/i,
    help: { hint: 'Diese Qualität bietet das Video nicht. Eine andere Auflösung wählen.', retryable: true },
  },
  {
    re: /no space left|disk full|enospc/i,
    help: { hint: 'Der Datenträger ist voll. Anderen Ordner wählen (e) oder Platz freimachen.', retryable: true },
  },
  {
    re: /ffmpeg (is )?not (found|installed)|ffprobe.*not found/i,
    help: { hint: 'ffmpeg fehlt. Installieren mit: brew install ffmpeg', retryable: false },
  },
  {
    re: /http error 429|too many requests|rate.?limit/i,
    help: { hint: 'YouTube bremst gerade. Ein paar Minuten warten oder Cookies setzen.', retryable: true },
  },
  {
    re: /http error 40[13]|forbidden|access denied/i,
    help: {
      hint: 'Der Zugriff wurde abgelehnt. Meist hilft es, Cookies aus dem Browser zu übernehmen.',
      retryable: true,
      needsCookies: true,
    },
  },
  {
    re: /timed? out|temporary failure|getaddrinfo|name or service not known|connection reset|network is unreachable/i,
    help: { hint: 'Netzwerkproblem – Verbindung prüfen und erneut versuchen.', retryable: true },
  },
  {
    re: /unable to download video data|unable to download webpage|http error 5\d\d/i,
    help: { hint: 'YouTube hat die Anfrage abgelehnt. Später erneut versuchen.', retryable: true },
  },
];

export function explainError(raw: string | undefined): ErrorHelp {
  if (!raw) return { retryable: true };
  for (const rule of RULES) if (rule.re.test(raw)) return rule.help;
  return { retryable: true };
}
