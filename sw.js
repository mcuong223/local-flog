// Cho phép app mở được cả khi không có mạng.
// Tên cache lấy theo APP_VERSION trong index.html (truyền qua ?v=...),
// nên khi cập nhật app chỉ cần tăng APP_VERSION.
const VERSION = new URL(self.location.href).searchParams.get('v') || '0';
const PREFIX = 'chitieu-';
const CACHE = PREFIX + VERSION;
// Thư mục gốc của app (vd. /local-flog/). App "Thu nhập" ở thư mục con thu-nhap/ có service worker riêng.
const SCOPE = new URL('./', self.location).pathname;
const OTHER_APPS = [SCOPE + 'thu-nhap/'];
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
// Chờ mạng tối đa bấy nhiêu ms khi mở app, quá thì dùng bản đã lưu cho nhanh
const NETWORK_TIMEOUT = 3000;

self.addEventListener('install', (e) => {
  // cache: 'reload' để bỏ qua bộ nhớ đệm HTTP, lấy đúng bản mới nhất
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // chỉ xóa cache cũ của chính app này, không đụng vào cache của app Thu nhập
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Chỉ trang chính của app (thư mục gốc hoặc index.html) mới đi qua cache.
// Các trang .html khác (vd. haptic-test.html) để trình duyệt tự tải, không đụng vào cache của app.
function isAppPage(url) {
  return url.pathname === SCOPE || url.pathname === SCOPE + 'index.html';
}

// Trang chính: ưu tiên mạng (luôn lấy bản mới nhất, bỏ qua bộ nhớ đệm HTTP),
// mất mạng hoặc mạng quá chậm thì dùng bản đã lưu.
async function networkFirst(req, url) {
  const cache = await caches.open(CACHE);
  const key = url.pathname.endsWith('/') ? './' : './index.html';
  const net = fetch(url.origin + url.pathname, { cache: 'no-store', credentials: 'same-origin' })
    .then((res) => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        cache.put('./', copy.clone());
        cache.put('./index.html', copy);
      }
      return res;
    });
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT, null));
  try {
    const res = await Promise.race([net, timeout]);
    if (res && res.ok) return res;
  } catch (err) { /* mất mạng */ }
  const cached = (await cache.match(key)) || (await cache.match('./index.html'));
  if (cached) return cached;
  return net; // chưa có gì trong cache: đành chờ mạng
}

// Icon, manifest...: dùng bản đã lưu cho nhanh, đồng thời tải bản mới ở nền
async function staleWhileRevalidate(e, req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  const net = fetch(req, { cache: 'no-cache' })
    .then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; })
    .catch(() => null);
  if (cached) { e.waitUntil(net); return cached; }
  return (await net) || Response.error();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.searchParams.has('check')) return; // kiểm tra phiên bản: đi thẳng ra mạng
  if (url.pathname.endsWith('/sw.js')) return;
  if (OTHER_APPS.some((p) => url.pathname.startsWith(p))) return; // app khác: không xử lý
  if (isAppPage(url)) { e.respondWith(networkFirst(req, url)); return; }
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) return;
  e.respondWith(staleWhileRevalidate(e, req));
});
