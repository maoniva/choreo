// Goes on to Choreo's own page, whose address is in the hash, once its server answers. A picture tells: it loads from
// another origin without the server having to allow it, and not from an error page of Tailscale's.
const page = new URL(location.hash.slice(1))
const PATIENCE_MS = 6000
const started = Date.now()

const look = () => {
  const icon = new Image()
  const again = (after) => { clearTimeout(late); icon.onload = icon.onerror = null; setTimeout(look, after) }
  const late = setTimeout(() => again(0), 8000)
  // Still here a while after going: it did not open after all.
  icon.onload = () => { again(10_000); location.replace(page) }
  icon.onerror = () => again(1500)
  icon.src = new URL(`/icon.png?${Date.now()}`, page)
}
look()
setInterval(() => { if (Date.now() - started > PATIENCE_MS) document.getElementById("failure").hidden = false }, 500)
