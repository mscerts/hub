// The menus built on Preline's "hs-dropdown" classes (https://preline.co/docs/dropdown.html). Only this part of the
// library is loaded, and only by the components that have a menu: the whole library was the site's largest script.
// Preline starts its menus when the window has loaded, after the last picture of the page; here they start with this
// script, and the later start finds them done.
import "preline/plugins/dropdown";

(
  window as Window & typeof globalThis & { HSDropdown: { autoInit(): void } }
).HSDropdown.autoInit();
