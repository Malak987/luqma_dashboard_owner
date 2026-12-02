export function printOrderElement(element: HTMLElement): void {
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
  style.textContent = '@page{size:A5;margin:10mm}body{font-family:Arial,sans-serif;color:#111;background:white;font-size:12pt;line-height:1.6}table{width:100%;border-collapse:collapse}td,th{padding:6px;text-align:start;border-bottom:1px solid #ccc}tr{break-inside:avoid}h1{font-size:22pt}p{overflow-wrap:anywhere}';
  target.head.append(style);
  const content = element.cloneNode(true) as HTMLElement;
  content.removeAttribute('hidden');
  target.body.append(content);
  const ready = Array.from(target.images).map((image) => image.decode().catch(() => undefined));
  void Promise.all(ready).then(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  });
}
