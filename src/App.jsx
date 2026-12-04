import React, { useEffect, useRef, useState } from 'react';
//https://globefleetlogistics-backend.onrender.com
const API_BASE = 'https://globefleetlogistics-backend.onrender.com'
const PAGE_FILES = {
  '/': '/legacy-pages/home.html',
  '/track': '/legacy-pages/track.html',
  '/services': '/legacy-pages/services.html',
};

function absoluteAssetUrl(value) {
  if (!value || value.startsWith('data:') || value.startsWith('blob:') || value.startsWith('#')) return value;
  if (value.startsWith('//')) return `https:${value}`;
  try {
    return new URL(value, `${window.location.origin}/`).href;
  } catch {
    return value;
  }
}

function clearLegacyHead() {
  document.head.querySelectorAll('[data-legacy-resource="true"]').forEach((node) => node.remove());
  document.body.querySelectorAll('script[data-legacy-script="true"]').forEach((node) => node.remove());
}

async function executeLegacyScripts(parsedDocument) {
  const scripts = Array.from(parsedDocument.querySelectorAll('script'));
  for (const oldScript of scripts) {
    const script = document.createElement('script');
    for (const attribute of Array.from(oldScript.attributes)) {
      if (attribute.name === 'src') script.src = absoluteAssetUrl(attribute.value);
      else script.setAttribute(attribute.name, attribute.value);
    }
    script.dataset.legacyScript = 'true';
    if (!oldScript.src) script.textContent = oldScript.textContent;

    if (script.src && !script.type.includes('module')) {
      await new Promise((resolve) => {
        script.onload = resolve;
        script.onerror = resolve;
        document.body.appendChild(script);
      });
    } else {
      document.body.appendChild(script);
    }
  }

  // The original WordPress scripts register handlers for these events. The
  // page is injected into the React shell after the browser's native events,
  // so replay them after the original markup and scripts are ready.
  document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
  window.dispatchEvent(new Event('load'));
}

async function showLegacyDocument(html, container) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  clearLegacyHead();
  document.title = parsed.title?.textContent || 'globefleet logistics';
  document.documentElement.lang = parsed.documentElement.lang || 'en-US';
  document.documentElement.className = parsed.documentElement.className || '';
  document.body.className = parsed.body.className || '';

  parsed.head.querySelectorAll('link[rel="stylesheet"], link[rel="preload"], link[rel="preconnect"], link[rel="dns-prefetch"], link[rel="icon"], link[rel="apple-touch-icon"]').forEach((oldLink) => {
    const link = document.createElement('link');
    const isStylesheetPreload = oldLink.rel === 'preload' && oldLink.as === 'style';

    // The original WordPress/Divi pages preload their most important CSS and
    // rely on an inline onload handler to change rel="preload" to
    // rel="stylesheet". When the page is reconstructed inside React, that
    // handler is not reliable across browsers/deployment security settings.
    // Promote CSS preloads directly to stylesheets so Divi's layout rules,
    // section backgrounds and spacing are applied immediately.
    Array.from(oldLink.attributes).forEach((attribute) => {
      const { name, value } = attribute;
      if (name === 'onload' || name === 'as') return;
      if (name === 'rel' && isStylesheetPreload) {
        link.setAttribute('rel', 'stylesheet');
        return;
      }
      // WordPress uses media="none" with an inline onload handler to
      // activate some stylesheets. Inline handlers are intentionally not
      // copied, so preserve the stylesheet by activating it here.
      if (name === 'media' && value === 'none') {
        link.setAttribute('media', 'all');
        return;
      }
      link.setAttribute(name, name === 'href' ? absoluteAssetUrl(value) : value);
    });

    if (isStylesheetPreload) link.setAttribute('rel', 'stylesheet');
    link.dataset.legacyResource = 'true';
    document.head.appendChild(link);
  });

  parsed.head.querySelectorAll('style').forEach((oldStyle) => {
    const style = document.createElement('style');
    style.textContent = oldStyle.textContent;
    style.dataset.legacyResource = 'true';
    document.head.appendChild(style);
  });

  // Divi's animation CSS starts .et_animated elements at opacity: 0 and
  // expects its WordPress page-load lifecycle to reveal them. This page is
  // mounted dynamically by React, after the browser's native load lifecycle.
  // Keep the original layout and content visible even if Divi's animation
  // initializer does not run in the reconstructed page.
  const visibilityFallback = document.createElement('style');
  visibilityFallback.dataset.legacyResource = 'true';
  visibilityFallback.textContent = `
    html body .et_animated,
    html body .et_had_animation,
    html body .et_animated * {
      visibility: visible;
    }
    html body .et_animated {
      opacity: 1 !important;
    }
  `;
  document.head.appendChild(visibilityFallback);

  container.innerHTML = parsed.body.innerHTML;
  await executeLegacyScripts(parsed);
}

export default function App() {
  const contentRef = useRef(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadStaticPage(pathname) {
    const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : '/';
    const file = PAGE_FILES[path] || PAGE_FILES['/'];
    const response = await fetch(file);
    if (!response.ok) throw new Error(`Unable to load page (${response.status}).`);
    return response.text();
  }

  async function displayHtml(html) {
    if (!contentRef.current) return;
    setError('');
    await showLegacyDocument(html, contentRef.current);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const html = await loadStaticPage(window.location.pathname);
        if (active) await displayHtml(html);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load this page.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    const onPopState = async () => {
      try {
        setLoading(true);
        const html = await loadStaticPage(window.location.pathname);
        await displayHtml(html);
      } catch (err) {
        setError(err.message || 'Unable to load this page.');
      } finally {
        setLoading(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      active = false;
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  useEffect(() => {
    const container = contentRef.current;
    if (!container) return undefined;

    const onClick = (event) => {
      const anchor = event.target.closest('a[href]');
      if (!anchor || anchor.target || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const path = url.pathname.replace(/\/$/, '') || '/';
      if (!PAGE_FILES[path]) return;
      event.preventDefault();
      window.history.pushState({}, '', `${path}${url.search}${url.hash}`);
      setLoading(true);
      loadStaticPage(path).then(displayHtml).catch((err) => setError(err.message)).finally(() => setLoading(false));
    };

    const onSubmit = async (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const trackingInput = form.querySelector('[name="wpcargo_tracking_number"]');
      if (!trackingInput) return;
      event.preventDefault();
      const submitButton = form.querySelector('[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`${API_BASE}/api/track`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wpcargo_tracking_number: trackingInput.value }),
        });
        const result = await response.json();
        if (!result.html) throw new Error(result.message || 'Unable to retrieve shipment information.');
        await displayHtml(result.html);
        window.history.pushState({}, '', '/track');
      } catch (err) {
        setError(err.message || 'Unable to connect to the tracking service. Please try again.');
        if (submitButton) submitButton.disabled = false;
      } finally {
        setLoading(false);
      }
    };

    container.addEventListener('click', onClick);
    container.addEventListener('submit', onSubmit);
    return () => {
      container.removeEventListener('click', onClick);
      container.removeEventListener('submit', onSubmit);
    };
  }, []);

  return (
    <>
      {error && (
        <div role="alert" style={{ position: 'fixed', zIndex: 2147483000, top: 8, right: 8, maxWidth: 360, padding: '8px 12px', background: '#8b1e1e', color: '#fff', borderRadius: 4, font: '13px Arial, sans-serif' }}>
          {error}
        </div>
      )}
      <div ref={contentRef} />
    </>
  );
}
