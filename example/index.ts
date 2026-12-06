import "./shared/style.css"
import "./index.css"

const demos = [
  {
    id: "graph",
    title: "Node graph",
    text: "500 nodes, curved edges, a live force layout. Hover and selection light up neighbours; labels placed only where they fit; pinch, wheel and kinetic pan.",
    uses: "PathView · LabelPlacer · attachZoomPan · hit testing",
  },
  {
    id: "map",
    title: "50k-shape map",
    text: "A procedural island of 50,000 tiles in one ShapeBatch: drawn and hit-tested through a spatial grid, simpler when small; landmarks load detail on demand, and a minimap follows the camera.",
    uses: "ShapeBatch · LevelOfDetailView · fitBounds · toBlob · surfaces",
  },
  {
    id: "chart",
    title: "Time-series chart",
    text: "Three years of daily data in three series. Drag or wheel to pan and zoom the time axis; axes and ticks follow; the legend toggles series.",
    uses: "LinearLayout · PathView · TextView · screen-space layers",
  },
  {
    id: "text",
    title: "Text playground",
    text: "Wrapping widths, alignment, right-to-left text, line limits and ellipsis, edited live from React through variables.",
    uses: "TextView · SceneCanvas (React) · Vars",
  },
  {
    id: "animation",
    title: "Animations",
    text: "Dozens of objects moved by tweens of variables: linear, ease, bounce and overshoot, colour blends, procedurally drawn pictures.",
    uses: "tween · interpolators · custom views",
  },
]

document.body.innerHTML = `
  <div class="home">
    <header>
      <h1>scen<span>iq</span> examples</h1>
      <p>A reactive, retained-mode 2D canvas library: views bound to variables, frames drawn only when something changed,
      layers and caching, level of detail. Each demo shows its own source.</p>
    </header>
    <div class="cards">
      ${demos
        .map(
          demo => `
        <a class="card" href="./${demo.id}/">
          <img src="./${demo.id}.png" alt="" onerror="this.remove()" />
          <h2>${demo.title}</h2>
          <p>${demo.text}</p>
          <small>${demo.uses}</small>
        </a>`,
        )
        .join("")}
    </div>
  </div>`
