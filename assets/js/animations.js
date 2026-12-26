/**
 * animations.js — Wrapper ringan berbasis Motion CDN
 * Menghormati prefers-reduced-motion & fallback aman jika CDN tidak tersedia.
 */
(function (global) {
  'use strict';

  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function getAnimateFn() {
    if (prefersReducedMotion()) return null;
    if (global.Motion && typeof global.Motion.animate === 'function') {
      return global.Motion.animate;
    }
    return null;
  }

  function animateTabPanel(el) {
    if (!el) return;
    var animate = getAnimateFn();
    if (!animate) return;
    try {
      animate(
        el,
        { opacity: [0, 1], transform: ['translateY(10px)', 'translateY(0px)'] },
        { duration: 0.28, easing: 'ease-out' }
      );
    } catch (e) {}
  }

  function animateCards(container, selector) {
    if (!container) return;
    var animate = getAnimateFn();
    if (!animate) return;
    var nodes = container.querySelectorAll(selector || '.mn-anim-card');
    for (var i = 0; i < Math.min(nodes.length, 16); i++) {
      try {
        animate(
          nodes[i],
          { opacity: [0, 1], transform: ['translateY(12px)', 'translateY(0px)'] },
          { duration: 0.28, delay: i * 0.035, easing: 'ease-out' }
        );
      } catch (e) {}
    }
  }

  function animateModalIn(panelEl) {
    if (!panelEl) return;
    var animate = getAnimateFn();
    if (!animate) return;
    try {
      animate(
        panelEl,
        { opacity: [0, 1], transform: ['scale(0.96) translateY(8px)', 'scale(1) translateY(0px)'] },
        { duration: 0.2, easing: 'ease-out' }
      );
    } catch (e) {}
  }

  function animateToastIn(el) {
    if (!el) return;
    var animate = getAnimateFn();
    if (!animate) return;
    try {
      animate(
        el,
        { opacity: [0, 1], transform: ['translateY(10px)', 'translateY(0px)'] },
        { duration: 0.22, easing: 'ease-out' }
      );
    } catch (e) {}
  }

  global.MN_ANIM = {
    animateTabPanel: animateTabPanel,
    animateCards: animateCards,
    animateModalIn: animateModalIn,
    animateToastIn: animateToastIn
  };
})(window);
