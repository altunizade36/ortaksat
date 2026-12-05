import { useEffect } from "react";
import { Platform } from "react-native";

/**
 * WEB HAREKET KATMANI (2026-12-06): kaydırınca beliren kartlar.
 * - Yalnız ekran DIŞINDA keşfedilen [data-card] öğeleri gizlenip görününce yükselerek gelir;
 *   ilk açılışta görünenlere dokunulmaz → LCP / SEO / ilk boyama etkilenmez, "yanıp sönme" olmaz.
 * - Aynı anda gelen kartlar 45 ms arayla (en çok 6 basamak) sırayla belirir.
 * - "Hareketi azalt" açıksa hiçbir şey yapmaz. Takip/analitik DEĞİLDİR (çerez rızası gerekmez).
 * CSS karşılığı app/+html.tsx: .os-pre / .os-in
 */
export function WebMotion() {
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new WeakSet<Element>();
    let batch = 0;
    let batchTimer: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        io.unobserve(el);
        el.style.transitionDelay = `${Math.min(batch, 6) * 45}ms`;
        batch += 1;
        if (batchTimer) clearTimeout(batchTimer);
        batchTimer = setTimeout(() => { batch = 0; }, 120);
        requestAnimationFrame(() => {
          el.classList.add("os-in");
          el.classList.remove("os-pre");
          // Geçiş bitince gecikmeyi temizle (hover geçişleri gecikmesin).
          setTimeout(() => { el.style.transitionDelay = ""; el.classList.remove("os-in"); }, 700);
        });
      }
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.08 });

    const vh = () => window.innerHeight || document.documentElement.clientHeight;
    const vw = () => window.innerWidth || document.documentElement.clientWidth;
    const scan = (root: ParentNode) => {
      const nodes = root.querySelectorAll?.("[data-card]") ?? [];
      nodes.forEach((n) => {
        if (seen.has(n)) return;
        seen.add(n);
        const r = (n as HTMLElement).getBoundingClientRect();
        const visible = r.bottom > 0 && r.top < vh() && r.right > 0 && r.left < vw();
        if (visible || r.width === 0) return; // ekrandaki ya da henüz ölçülmemiş öğe → olduğu gibi kalır
        n.classList.add("os-pre");
        io.observe(n);
      });
    };
    // İlk tarama: ilk boyamadan sonra (görünenler zaten çizilmiş olur).
    const first = setTimeout(() => scan(document), 400);
    // Sonradan yüklenen listeler (sayfalama, sekme değişimi, rota geçişi).
    let pending = false;
    const mo = new MutationObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; scan(document); });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { clearTimeout(first); mo.disconnect(); io.disconnect(); if (batchTimer) clearTimeout(batchTimer); };
  }, []);
  return null;
}
