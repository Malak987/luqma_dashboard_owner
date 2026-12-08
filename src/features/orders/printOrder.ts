import QRCode from 'qrcode';

export function printOrderElement(element: HTMLElement, layout: 'invoice' | 'ticket' = 'invoice'): void {
  const frame = document.createElement('iframe');
  frame.title = 'Luqma print';
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  document.body.append(frame);
  const target = frame.contentDocument;
  if (!target) { frame.remove(); return; }
  target.open();
  target.write('<!doctype html><html><head><title>Luqma</title></head><body></body></html>');
  target.close();
  const style = target.createElement('style');
  style.textContent = `
    @page { size: 80mm auto; margin: 4mm; }
    body { width: 72mm; margin: 0 auto; font-family: Arial,sans-serif; color: #111; background: white; font-size: ${layout === 'ticket' ? '10pt' : '9pt'}; line-height: 1.4; }
    article { --border: #ccc; color: #111; overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; }
    td,th { padding: 8px 4px; text-align: start; border-bottom: 1px solid #ccc; }
    tr,.ticket-items li,.receipt-notes { break-inside: avoid; }
    .receipt-heading,.receipt-parties { display: flex; justify-content: space-between; gap: 20px; }
    [data-layout=ticket] .receipt-heading,[data-layout=ticket] .receipt-parties { display: block; }
    .receipt-number { font-size: 16pt; }
    .receipt-brand { display:flex; flex-direction:column; align-items:center; text-align:center; gap:4px; }
    .receipt-brand img { object-fit:contain; }
    .receipt-store-logo { width:42px; height:42px; }
    .receipt-luqma-logo { width:46px; height:auto; }
    .receipt-heading { align-items:center; flex-direction:column; text-align:center; gap:8px; }
    .receipt-meta { align-items:center; text-align:center; }
    .receipt-parties { display:block; }
    .receipt-party { padding:7px; margin:6px 0; }
    .receipt-table th,.receipt-table td { padding:5px 2px; font-size:8pt; }
    .receipt-totals { padding:8px; }
    .receipt-totals > div { display:flex; justify-content:space-between; gap: 6px; }
    .receipt-total { border-top: 2px solid #111; font-weight: bold; font-size: 12pt; }
    .receipt-footer { display:flex; flex-direction:column; align-items:center; gap:6px; }
    .receipt-m2f-logo { display:block; width:18mm; max-height:13mm; object-fit:contain; background:transparent; }
    .receipt-table { table-layout:fixed; }
    .receipt-table th:first-child,.receipt-table td:first-child { width:48%; }
    .receipt-table th:nth-child(2),.receipt-table td:nth-child(2) { width:12%; }
    .receipt-table th:nth-child(3),.receipt-table td:nth-child(3),.receipt-table th:nth-child(4),.receipt-table td:nth-child(4) { width:20%; }
    .receipt-number { overflow-wrap:anywhere; }
    .receipt-party p { margin:3px 0; }
    .order-receipt { overflow:visible; }
    .ticket-items { list-style:none; padding:0; }
    .ticket-items li { padding:12px 0; border-bottom: 1px dashed #888; }
    .ticket-items strong { font-size: 15pt; }
    .order-location { display:flex; flex-direction:column; align-items:center; gap:3px; text-align:center; margin:8px 0 0; break-inside:avoid; font-size:8pt; }
    .order-location img { display:block; width:22mm; height:22mm; margin:0 auto; object-fit:contain; }
    .order-location a { overflow-wrap:anywhere; }
    a { color: #111; }
  `;
  target.head.append(style);
  const content = element.cloneNode(true) as HTMLElement;
  content.removeAttribute('hidden');
  target.body.append(content);
  const prepare = async () => {
    for (const location of target.querySelectorAll<HTMLElement>('[data-maps-url]')) {
      const url = location.dataset.mapsUrl;
      if (!url) continue;
      try {
        const image = target.createElement('img');
        image.src = await QRCode.toDataURL(url, { width: 200, margin: 4, errorCorrectionLevel: 'M' });
        image.width = 160;
        image.height = 160;
        location.querySelectorAll('img').forEach((previous) => previous.remove());
        location.prepend(image);
      } catch {
        const error = target.createElement('p');
        error.textContent = location.dataset.qrError ?? '';
        location.append(error);
      }
    }
    await Promise.all(Array.from(target.images).map((image) => image.decode().catch(() => undefined)));
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  void prepare();
}
