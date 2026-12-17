import { useCallback, useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Copy, Download, FileText, Printer, QrCode, RefreshCw, ShieldOff } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest } from '../lib/api';
import type { GeneratedQrPayload, QrCodeRecord, WeddingEvent } from '../types/platform';

interface QrPosterStudioProps {
  events: WeddingEvent[];
  selectedEventId?: string;
}

const POSTER_THEMES = [
  { id: 'champagne_editorial', name: 'Champagne Editorial', bg: '#FCFBFA', fg: '#0D1526', accent: '#C9A97E' },
  { id: 'midnight_navy', name: 'Midnight Navy Gold', bg: '#0D1526', fg: '#FCFBFA', accent: '#E8DCC8' },
  { id: 'lavender_mist', name: 'Lavender Atelier', bg: '#F4F1FA', fg: '#0D1526', accent: '#7C6BA6' },
] as const;

export function QrPosterStudio({ events, selectedEventId }: QrPosterStudioProps) {
  const { authToken, branding } = usePlatform();
  const [eventId, setEventId] = useState(selectedEventId || events[0]?.id || '');
  const [qrList, setQrList] = useState<QrCodeRecord[]>([]);
  const [generated, setGenerated] = useState<GeneratedQrPayload | null>(null);
  const [label, setLabel] = useState('Reception Table Poster');
  const [posterTheme, setPosterTheme] = useState<(typeof POSTER_THEMES)[number]['id']>('champagne_editorial');
  const [customHeadline, setCustomHeadline] = useState('Scan to Find Your Wedding Photos');
  const [expiresAt, setExpiresAt] = useState('');
  const [revokePrevious, setRevokePrevious] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (selectedEventId) setEventId(selectedEventId);
    else if (!eventId && events[0]?.id) setEventId(events[0].id);
  }, [selectedEventId, events, eventId]);

  const currentEvent = events.find((e) => e.id === eventId) || null;
  const theme = POSTER_THEMES.find((t) => t.id === posterTheme) || POSTER_THEMES[0];

  const loadQrList = useCallback(async () => {
    if (!eventId || !authToken) return;
    try {
      const res = await apiRequest<{ qrCodes: QrCodeRecord[] }>(`/api/events/${eventId}/qr-codes`, {
        token: authToken,
      });
      setQrList(res.qrCodes ?? []);
    } catch {
      setQrList([]);
    }
  }, [eventId, authToken]);

  useEffect(() => {
    void loadQrList();
  }, [loadQrList]);

  const generateNewQr = async () => {
    if (!eventId || !authToken) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<GeneratedQrPayload>(`/api/events/${eventId}/qr-codes`, {
        method: 'POST',
        token: authToken,
        body: {
          label,
          poster_theme: posterTheme,
          custom_headline: customHeadline,
          expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
          revoke_previous: revokePrevious,
        },
      });
      setGenerated(res);
      await loadQrList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate QR code.');
    } finally {
      setBusy(false);
    }
  };

  const revokeQr = async (id: string) => {
    if (!authToken) return;
    try {
      await apiRequest(`/api/qr-codes/${id}/revoke`, { method: 'POST', token: authToken });
      await loadQrList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke QR code.');
    }
  };

  const downloadPng = () => {
    if (!generated || !currentEvent) return;
    const a = document.createElement('a');
    a.href = generated.pngDataUrl;
    a.download = `${currentEvent.title.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}-qr.png`;
    a.click();
  };

  const downloadSvg = () => {
    if (!generated || !currentEvent) return;
    const blob = new Blob([generated.svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentEvent.title.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}-qr.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPrintablePdf = () => {
    if (!generated || !currentEvent) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const isDark = theme.id === 'midnight_navy';

    doc.setFillColor(theme.bg);
    doc.rect(0, 0, 210, 297, 'F');

    // Architectural double frame border
    doc.setDrawColor(theme.accent);
    doc.setLineWidth(0.7);
    doc.rect(14, 14, 182, 269);
    doc.setLineWidth(0.25);
    doc.rect(18, 18, 174, 261);

    doc.setTextColor(isDark ? '#E8DCC8' : '#7C6BA6');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(branding.company_name.toUpperCase(), 105, 38, { align: 'center' });

    doc.setTextColor(theme.fg);
    doc.setFont('times', 'bold');
    doc.setFontSize(30);
    doc.text(currentEvent.couple_names || currentEvent.title, 105, 60, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.text(
      `${currentEvent.event_date}${currentEvent.venue ? `  ·  ${currentEvent.venue}` : ''}`,
      105,
      72,
      { align: 'center' }
    );

    // White QR mat card
    doc.setFillColor('#FFFFFF');
    doc.roundedRect(52, 88, 106, 106, 4, 4, 'F');
    doc.addImage(generated.pngDataUrl, 'PNG', 58, 94, 94, 94);

    doc.setTextColor(theme.fg);
    doc.setFont('times', 'bold');
    doc.setFontSize(20);
    doc.text(customHeadline || 'Scan to Find Your Wedding Photos', 105, 218, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text('1. Scan the QR code   ·   2. Take a quick selfie   ·   3. Download your HD photos', 105, 232, {
      align: 'center',
    });

    doc.setTextColor(isDark ? '#C8D0DF' : '#6B7280');
    doc.setFontSize(9);
    doc.text(branding.footer_text || branding.company_name, 105, 266, { align: 'center' });

    doc.save(`${currentEvent.title.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}-qr-poster.pdf`);
  };

  if (events.length === 0) {
    return (
      <div className="bg-white border border-[#E5E0D8] rounded-xl p-10 text-center">
        <QrCode className="w-8 h-8 mx-auto text-[#9C7F54] mb-3" />
        <p className="text-sm font-semibold text-[#0D1526]">Create a wedding event first</p>
        <p className="text-xs text-[#6B7280] mt-1">
          Once you create an event, you can generate cryptographically secure QR codes and printable posters here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
      {/* Configuration & Security Controls */}
      <div className="xl:col-span-6 space-y-6">
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#0D1526]">Generate Secure Event QR Code</h3>
            <p className="text-xs text-[#6B7280] mt-0.5">
              192-bit cryptographic tokens stored exclusively as SHA-256 hashes. Raw links never expose Supabase storage URLs.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#3E4758] mb-1">Wedding Event</label>
              <select
                value={eventId}
                onChange={(e) => {
                  setEventId(e.target.value);
                  setGenerated(null);
                }}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({ev.event_date})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3E4758] mb-1">QR Label</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3E4758] mb-1">Expiry Date (Optional)</label>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#3E4758] mb-1">Poster Headline</label>
              <input
                type="text"
                value={customHeadline}
                onChange={(e) => setCustomHeadline(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#3E4758] mb-1.5">Poster Design Theme</label>
              <div className="grid grid-cols-3 gap-2">
                {POSTER_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPosterTheme(t.id)}
                    className={`p-2.5 rounded-lg border text-left text-xs font-medium cursor-pointer transition-colors ${
                      posterTheme === t.id
                        ? 'border-[#0D1526] bg-[#F6F4F0] text-[#0D1526]'
                        : 'border-[#E5E0D8] text-[#4A5366]'
                    }`}
                  >
                    <span
                      className="block w-full h-3 rounded-sm mb-1.5 border border-black/10"
                      style={{ backgroundColor: t.bg }}
                    />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#4A5366] cursor-pointer">
            <input
              type="checkbox"
              checked={revokePrevious}
              onChange={(e) => setRevokePrevious(e.target.checked)}
              className="accent-[#0D1526]"
            />
            Revoke all previous active QR codes for this event when generating
          </label>

          {error && <p className="text-xs text-rose-700 bg-rose-50 p-3 rounded-lg">{error}</p>}

          <button
            type="button"
            onClick={generateNewQr}
            disabled={busy}
            className="w-full py-3 text-sm font-semibold text-white rounded-lg flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            style={{ backgroundColor: branding.primary_color || '#0D1526' }}
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Generating Secure Token...' : 'Generate New Secure QR Code'}
          </button>
        </div>

        {/* Active & Historical QR Codes + Scan Analytics */}
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-6">
          <h3 className="text-sm font-semibold text-[#0D1526] mb-4">Issued QR Codes &amp; Scan Analytics</h3>
          {qrList.length === 0 ? (
            <p className="text-xs text-[#6B7280]">No QR codes issued for this event yet.</p>
          ) : (
            <div className="divide-y divide-[#F0ECE4]">
              {qrList.map((qr) => (
                <div key={qr.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#0D1526]">{qr.label}</p>
                    <p className="text-[#6B7280] font-mono-tabular mt-0.5">
                      Prefix {qr.token_prefix}… · {qr.scan_count} scans ·{' '}
                      {qr.revoked_at ? 'Revoked' : qr.expires_at ? `Expires ${qr.expires_at.slice(0, 10)}` : 'Active'}
                    </p>
                  </div>
                  {!qr.revoked_at && (
                    <button
                      type="button"
                      onClick={() => revokeQr(qr.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer shrink-0"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Printable Poster Preview */}
      <div className="xl:col-span-6 space-y-4">
        <div
          className="rounded-2xl border p-8 lg:p-10 text-center transition-colors"
          style={{
            backgroundColor: theme.bg,
            color: theme.fg,
            borderColor: theme.accent,
          }}
        >
          <div className="border p-6 lg:p-8 rounded-xl" style={{ borderColor: `${theme.accent}90` }}>
            {branding.logo_url ? (
              <img
                src={branding.logo_url}
                alt={branding.company_name}
                className="h-9 mx-auto object-contain mb-3"
              />
            ) : (
              <p className="text-[11px] font-semibold tracking-[0.22em] uppercase mb-3" style={{ color: theme.accent }}>
                {branding.company_name}
              </p>
            )}

            <h3 className="font-editorial text-3xl lg:text-4xl font-semibold">
              {currentEvent?.couple_names || currentEvent?.title}
            </h3>
            <p className="text-xs opacity-75 mt-1.5 mb-6">
              {currentEvent?.event_date}
              {currentEvent?.venue ? ` · ${currentEvent.venue}` : ''}
            </p>

            <div className="w-56 h-56 mx-auto rounded-xl bg-white p-3.5 shadow-sm flex items-center justify-center">
              {generated ? (
                <img src={generated.pngDataUrl} alt="Event QR Code" className="w-full h-full object-contain" />
              ) : (
                <div className="text-center text-[#6B7280] px-4">
                  <QrCode className="w-10 h-10 mx-auto mb-2 opacity-40" />
                  <p className="text-xs">Click “Generate New Secure QR Code” to preview and export.</p>
                </div>
              )}
            </div>

            <p className="font-editorial text-2xl font-medium mt-6">{customHeadline}</p>
            <p className="text-xs opacity-75 mt-1.5">Scan · Smile · Download Your HD Memories</p>
          </div>
        </div>

        {generated && (
          <div className="bg-white border border-[#E5E0D8] rounded-xl p-4 space-y-3 no-print">
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={generated.qrUrl}
                className="flex-1 px-3 py-2 text-xs font-mono bg-[#F6F4F0] border border-[#E5E0D8] rounded-lg text-[#0D1526]"
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(generated.qrUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? 'Copied' : 'Copy Link'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadPng}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={downloadSvg}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download SVG
              </button>
              <button
                type="button"
                onClick={downloadPrintablePdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0D1526] text-white hover:bg-[#19253F] cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Printable PDF Poster
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Directly
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
