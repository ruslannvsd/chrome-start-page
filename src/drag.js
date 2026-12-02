export function setupDrag(grid, onMove) {
  let drag;
  let frame = 0;
  let releasedGrip;

  function updateTarget() {
    const { x, y, card, preview } = drag;
    preview.style.left = Math.max(4, Math.min(x + 14, innerWidth - preview.offsetWidth - 4)) + 'px';
    preview.style.top = Math.max(4, Math.min(y + 14, innerHeight - preview.offsetHeight - 4)) + 'px';
    const hit = document.elementFromPoint(x, y);
    const home = hit?.closest('[data-destination]');
    const tile = hit?.closest('.card[data-id]');
    let target;
    if (home) {
      target = { element: home, id: home.dataset.destination, placement: 'inside' };
    } else if (tile && tile !== card && !card.contains(tile)) {
      const bounds = tile.getBoundingClientRect();
      const fraction = (x - bounds.left) / bounds.width;
      const nested = tile.parentElement !== grid;
      const inside = tile.dataset.kind === 'folder' && fraction >= .20 && fraction <= .80;
      const before = nested ? y < bounds.top + bounds.height / 2 : fraction < .5;
      target = { element: tile, id: tile.dataset.id, placement: inside ? 'inside' : before ? 'before' : 'after' };
    }
    if (drag.target) drag.target.element.classList.remove('drop-' + drag.target.placement);
    if (target) target.element.classList.add('drop-' + target.placement);
    drag.target = target;
  }

  function scrollNearEdge() {
    if (!drag?.preview) return;
    const edge = 70;
    const pixels = drag.y < edge ? -Math.ceil((edge - drag.y) / 4) :
      drag.y > innerHeight - edge ? Math.ceil((drag.y - innerHeight + edge) / 4) : 0;
    if (pixels) {
      window.scrollBy(0, pixels);
      updateTarget();
    }
    frame = requestAnimationFrame(scrollNearEdge);
  }

  function finish(shouldMove = false) {
    if (!drag) return;
    const { handle, pointerId, card, preview, target } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    preview?.remove();
    card.classList.remove('drag-source');
    target?.element.classList.remove('drop-' + target.placement);
    document.body.classList.remove('dragging');
    if (!shouldMove && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    if (preview && shouldMove && target) {
      // Keep the captured grip connected until Chromium has dispatched touchend.
      requestAnimationFrame(() => onMove(card.dataset.id, target.id, target.placement));
    }
  }

  grid.addEventListener('click', event => {
    if (releasedGrip && event.detail && event.target.closest('.drag-handle') === releasedGrip) {
      event.preventDefault();
      event.stopPropagation();
      releasedGrip = null;
    }
  }, true);

  grid.addEventListener('pointerdown', event => {
    releasedGrip = null;
    const handle = event.target.closest('.drag-handle');
    if (!handle || drag || !event.isPrimary || event.button !== 0) return;
    const card = handle.closest('.card');
    drag = { pointerId: event.pointerId, handle, card, startX: event.clientX, startY: event.clientY };
    handle.setPointerCapture(event.pointerId);
  });
  // Suppress Chromium’s native gesture only during a handle drag.
  grid.addEventListener('touchmove', event => {
    if (drag && event.cancelable) event.preventDefault();
  }, { passive: false });

  grid.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.preview) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 7) return;
      drag.preview = document.createElement('div');
      drag.preview.className = 'drag-preview';
      drag.preview.dataset.color = drag.card.dataset.color;
      drag.preview.append(drag.card.querySelector('.tile-icon').cloneNode(true));
      drag.preview.setAttribute('aria-hidden', 'true');
      document.body.append(drag.preview);
      document.body.classList.add('dragging');
      drag.card.classList.add('drag-source');
      frame = requestAnimationFrame(scrollNearEdge);
    }
    updateTarget();
  });
  grid.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.preview) {
      drag.x = event.clientX;
      drag.y = event.clientY;
      updateTarget();
      // A mouse drag can synthesize a click on the captured grip after release.
      releasedGrip = drag.handle;
    }
    finish(true);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    grid.addEventListener(type, event => { if (drag?.pointerId === event.pointerId) finish(); });
  }
  window.addEventListener('blur', () => finish());
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finish();
    }
  });
  return () => finish();
}
