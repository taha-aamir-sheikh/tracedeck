/**
 * Runs inside the page: a drawn cursor (videos show none), a caption bar and the end card, in
 * TraceDeck's own font and colors. It touches nothing of the app.
 */
export function overlay() {
  const SVG = "http://www.w3.org/2000/svg";
  const css = `
    #demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none;
      filter: drop-shadow(0 2px 3px rgb(0 0 0 / 60%)); will-change: transform; }
    .demo-ring { position: fixed; z-index: 2147483646; pointer-events: none; width: 28px; height: 28px;
      margin: -14px 0 0 -14px; border: 2px solid #ff6a3d; border-radius: 50%;
      animation: demo-ring 450ms ease-out forwards; }
    @keyframes demo-ring { from { transform: scale(0.3); opacity: 0.9; } to { transform: scale(1.4); opacity: 0; } }
    #demo-caption { position: fixed; left: 50%; bottom: 28px; z-index: 2147483645; pointer-events: none;
      display: flex; align-items: center; gap: 12px; padding: 11px 22px 11px 17px;
      background: rgb(16 18 22 / 94%); border: 1px solid #2a2f38; border-radius: 12px;
      box-shadow: 0 12px 40px rgb(0 0 0 / 55%); color: #ecedef;
      font: 600 21px/1.3 Geist, system-ui, sans-serif; letter-spacing: -0.01em;
      opacity: 0; transform: translate(-50%, 10px); transition: opacity 300ms ease, transform 300ms ease; }
    #demo-caption.shown { opacity: 1; transform: translate(-50%, 0); }
    #demo-caption i { width: 9px; height: 9px; border-radius: 50%; background: #ff6a3d; flex: none; }
    #demo-end { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-content: center;
      justify-items: center; gap: 22px; background: #0a0b0e; color: #ecedef; opacity: 0;
      transition: opacity 700ms ease; font-family: Geist, system-ui, sans-serif; }
    #demo-end.shown { opacity: 1; }
    #demo-end .name { display: flex; align-items: center; gap: 14px; font-size: 58px; font-weight: 600;
      letter-spacing: -0.03em; }
    #demo-end .command { padding: 11px 24px; border: 1px solid #2a2f38; border-radius: 12px;
      background: #101216; color: #ff6a3d; font: 500 30px "Geist Mono", ui-monospace, monospace; }
    #demo-end .link { color: #9ba1ad; font-size: 21px; }
    #demo-end .promise { color: #8b919d; font: 14px "Geist Mono", ui-monospace, monospace; }`;

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const svg = (viewBox, width, path, attributes) => {
    const image = document.createElementNS(SVG, "svg");
    image.setAttribute("viewBox", viewBox);
    image.setAttribute("width", String(width));
    const line = document.createElementNS(SVG, "path");
    line.setAttribute("d", path);
    for (const [name, value] of Object.entries(attributes))
      line.setAttribute(name, value);
    image.append(line);
    return image;
  };

  const mount = () => {
    const style = make("style");
    style.textContent = css;
    document.head.append(style);

    const cursor = make("div");
    cursor.id = "demo-cursor";
    cursor.append(
      svg("0 0 14 21", 19, "M1 1v16.5l4.3-4.2 3 6.7 2.6-1.1-3-6.6h6.1z", {
        fill: "#ffffff",
        stroke: "#0a0b0e",
        "stroke-width": "1.2",
        "stroke-linejoin": "round",
      }),
    );
    document.body.append(cursor);
    addEventListener(
      "mousemove",
      ({ clientX, clientY }) => {
        cursor.style.transform = `translate(${clientX - 2}px, ${clientY - 2}px)`;
      },
      true,
    );
    addEventListener(
      "mousedown",
      ({ clientX, clientY }) => {
        const ring = make("div", "demo-ring");
        ring.style.left = `${clientX}px`;
        ring.style.top = `${clientY}px`;
        document.body.append(ring);
        setTimeout(() => ring.remove(), 500);
      },
      true,
    );

    const caption = make("div");
    caption.id = "demo-caption";
    const words = make("span");
    caption.append(make("i"), words);
    document.body.append(caption);
    window.demoCaption = (text) =>
      new Promise((done) => {
        caption.classList.remove("shown");
        setTimeout(
          () => {
            words.textContent = text;
            caption.classList.add("shown");
            setTimeout(done, 300);
          },
          words.textContent ? 300 : 0,
        );
      });

    window.demoEndCard = () => {
      const end = make("div");
      end.id = "demo-end";
      const name = make("div", "name");
      name.append(
        svg("0 0 16 16", 54, "M1 10h3l2.5-6 3 9 2-5H15", {
          fill: "none",
          stroke: "#ff6a3d",
          "stroke-width": "1.6",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        }),
        "TraceDeck",
      );
      end.append(
        name,
        make("div", "command", "npx tracedeck"),
        make("div", "link", "github.com/taha-aamir-sheikh/tracedeck"),
        make("div", "promise", "100% local · read-only · open source"),
      );
      document.body.append(end);
      caption.classList.remove("shown");
      requestAnimationFrame(() => end.classList.add("shown"));
    };
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", mount);
  else mount();
}
