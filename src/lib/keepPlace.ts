// A button that switches itself off while it works ("Refresh", "Save") makes the browser forget where the keyboard was: the next Tab starts at the top of the page.
// This remembers the button that was pressed with the keyboard and gives it the focus back once it works again, unless the person has moved on by themselves.
const waitAtMost = 30_000;

export function keepPlace(root: Document = document): void {
  let stop = () => {};
  root.addEventListener("click", (event) => {
    if (event.detail !== 0) return; // a mouse or a finger does not lose its place
    const button = (event.target as Element | null)?.closest?.("button");
    if (!button || root.activeElement !== button) return;
    stop();
    const watch = new MutationObserver(() => {
      if (button.disabled) return;
      if (root.activeElement === root.body || root.activeElement === null) button.focus({ preventScroll: true });
      if (root.activeElement !== button) stop();
    });
    const end = window.setTimeout(() => stop(), waitAtMost);
    stop = () => { watch.disconnect(); window.clearTimeout(end); };
    watch.observe(button, { attributes: true, attributeFilter: ["disabled"] });
  });
}
