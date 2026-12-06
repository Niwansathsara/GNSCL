(() => {
  'use strict';
  const routes = new Set(['home', 'library', 'subjects', 'about']);
  const targets = [
    '.hero-copy', '.hero-visual', '.hero-bottom-note',
    '.quick-stats .stat-item', '.quick-stats .stat-footnote',
    '.member-stats-heading', '.member-stat-card', '.member-stats-note',
    '#library .section-heading', '#library .library-toolbar', '#library .filter-row',
    '#library .result-line', '#library .video-grid', '#library .empty-state',
    '#subjects .subjects-copy', '#subjects .subject-card',
    '#about .about-intro-card', '#about .about-section', '#about .about-policy-card',
    '.site-footer .footer-inner', '.site-footer .permission-note'
  ];
  const start = () => {
    const route = document.body?.dataset.pageRoute || 'home';
    if (!routes.has(route)) return;
    const elements = [...new Set(targets.flatMap((selector) => [...document.querySelectorAll(selector)]))];
    if (!elements.length) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      elements.forEach((element) => element.classList.add('gns-home-reveal', 'is-revealed'));
      return;
    }
    elements.forEach((element, index) => {
      element.classList.add('gns-home-reveal');
      element.style.setProperty('--gns-reveal-delay', `${Math.min(index * 32, 160)}ms`);
    });
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.10, rootMargin: '0px 0px -28px 0px' });
    elements.forEach((element) => observer.observe(element));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
