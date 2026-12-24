/**
 * Serving a club site's unpublished version on the preview's own address.
 * Reading only: nothing a preview shows can book, pay or sign anyone in.
 */
export const SITE_PREVIEW_PATH_HEADER = "x-duna-preview-path";

export const bearer = (request: Request) =>
  request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];

/** What the browser says that the site's pages need to hear. */
const PASS_ON = [
  "accept",
  "accept-language",
  "if-modified-since",
  "if-none-match",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-router-state-tree",
  "next-url",
  "range",
  "rsc",
  "user-agent",
];
export function requestHeaders(from: Headers, cookie?: string): Headers {
  const headers = new Headers();
  for (const name of PASS_ON) {
    const value = from.get(name);
    if (value) headers.set(name, value);
  }
  if (cookie) headers.set("cookie", cookie);
  return headers;
}

/** Set by us, by the connection, or meant for another address. */
const DROP = [
  "cache-control",
  "connection",
  "content-encoding",
  "content-length",
  "content-security-policy-report-only",
  "link",
  "nel",
  "report-to",
  "server",
  "set-cookie",
  "strict-transport-security",
  "transfer-encoding",
  "x-frame-options",
];
export function responseHeaders(
  from: Headers,
  options: { readonly frames: readonly string[]; readonly path: string },
): Headers {
  const headers = new Headers(from);
  for (const name of DROP) headers.delete(name);
  for (const name of [...headers.keys()])
    if (/^(?:x-vercel-|x-powered-by|cdn-|vercel-)/.test(name))
      headers.delete(name);
  const kept = headers
    .get("content-security-policy")
    ?.split(";")
    .map((rule) => rule.trim())
    .filter((rule) => rule && !/^frame-ancestors\b/i.test(rule));
  headers.set(
    "content-security-policy",
    [...(kept ?? []), `frame-ancestors ${options.frames.join(" ")}`].join("; "),
  );
  headers.set(
    "cache-control",
    // Named by what is in them, so they never change.
    options.path.startsWith("/_next/static/")
      ? "private, max-age=86400, immutable"
      : "private, no-store",
  );
  headers.set("x-robots-tag", "noindex, nofollow");
  // The code is in this address; other websites aren't told it.
  headers.set("referrer-policy", "same-origin");
  return headers;
}

/**
 * Where a redirect goes: another page of the same preview, or `undefined`
 * for somewhere else, which the preview doesn't follow.
 */
export function redirectPath(
  location: string,
  path: string,
  own: readonly string[],
): string | undefined {
  const url = new URL(location, new URL(path, own[0]));
  return own.includes(url.origin)
    ? `${url.pathname}${url.search}${url.hash}`
    : undefined;
}

/**
 * Runs in every page of a preview: tells the editor which page is open, and
 * opens other websites in a tab of their own, because most refuse to be
 * shown in a frame. While Duna works, the editor names the words it is
 * changing and this puts a skeleton over their part of the page; when the new
 * version opens, the changed parts rise in. Everything it draws sits outside
 * the site's own elements, and it listens to the editor only.
 */
export const pageScript = (editor: string) =>
  `<script>(${PAGE.trim()})(${JSON.stringify(editor)})</script>`;
const PAGE = String.raw`(editor)=>{
if(parent===window)return;
const tell=(what)=>parent.postMessage(what,editor);
const say=()=>tell({duna:"page",path:location.pathname});
for(const name of ["pushState","replaceState"]){const was=history[name];history[name]=function(){const out=was.apply(this,arguments);say();return out}}
addEventListener("popstate",say);
addEventListener("click",(event)=>{const link=event.target instanceof Element&&event.target.closest("a[href]");
if(link&&/^https?:$/.test(link.protocol)&&link.origin!==location.origin){link.target="_blank";link.rel="noopener"}},true);
let rest;addEventListener("scroll",()=>{clearTimeout(rest);rest=setTimeout(()=>tell({duna:"scroll",y:scrollY}),150)},{passive:true});

const still=matchMedia("(prefers-reduced-motion: reduce)");
const plain=(text)=>text.replace(/\s+/g," ").trim();
const PART="section,article,header,footer,form,aside";
const parts=(places)=>{
  const all=[...document.body.querySelectorAll("*")].filter((el)=>!el.closest("script,style,template,noscript")),found=[];
  for(const place of places){
    let best,size=Infinity;
    for(const el of all){const text=el.textContent;if(text.length<size*1.2+99&&el.getClientRects().length){const words=plain(text);if(words.length<size&&words.includes(place)){best=el;size=words.length}}}
    if(!best)continue;
    let part=best.closest(PART);
    if(!part||part.getBoundingClientRect().height>innerHeight*2)part=best.parentElement===document.body?best:best.parentElement;
    if(!found.some((other)=>other.contains(part))){for(let i=found.length;i--;)if(part.contains(found[i]))found.splice(i,1);found.push(part)}
  }
  return found};

let covers=[],watching;
const box=(style)=>{const el=document.createElement("div");Object.assign(el.style,style);return el};
const ground=(part)=>{
  for(let el=part;el;el=el.parentElement){const color=getComputedStyle(el).backgroundColor;if(!/^(transparent|rgba\(.*, 0\))$/.test(color))return color}
  return "Canvas"};
const cover=(part)=>{
  const at=part.getBoundingClientRect(),ink=getComputedStyle(part).color;
  const veil=box({position:"absolute",left:at.left+scrollX+"px",top:at.top+scrollY+"px",width:at.width+"px",height:at.height+"px",overflow:"hidden",zIndex:"2147483000",pointerEvents:"none",background:ground(part),color:ink});
  veil.setAttribute("aria-hidden","true");
  const bones=[];
  const bone=(x,y,width,height,round)=>{const el=box({position:"absolute",left:x-at.left+"px",top:y-at.top+"px",width:width+"px",height:height+"px",borderRadius:round+"px",background:"currentColor",opacity:".13"});bones.push(el);veil.append(el)};
  for(const el of part.querySelectorAll("img,video,picture,svg,h1,h2,h3,h4,p,li,a,button,dt,dd,figcaption,blockquote,label")){
    if(bones.length>80)break;
    const r=el.getBoundingClientRect();if(r.width<8||r.height<8)continue;
    if(el.matches("img,video,picture,svg")){if(!el.closest("a,button,p")||r.width>48)bone(r.left,r.top,r.width,r.height,8);continue}
    if(!plain(el.textContent)||el.querySelector("h1,h2,h3,h4,p,li,a,button,dt,dd,img,video"))continue;
    const look=getComputedStyle(el),font=parseFloat(look.fontSize),line=parseFloat(look.lineHeight)||font*1.3,rows=Math.max(1,Math.min(8,Math.round(r.height/line)));
    if(el.matches("a,button")&&rows===1){bone(r.left,r.top,r.width,r.height,Math.min(r.height/2,parseFloat(look.borderRadius)||6));continue}
    for(let row=0;row<rows;row++)bone(r.left,r.top+(r.height/rows)*(row+.5)-font*.4,rows>1&&row===rows-1?r.width*.6:Math.min(r.width,plain(el.textContent).length*font*.6),font*.8,font*.4)}
  document.documentElement.append(veil);
  if(!still.matches){
    veil.animate([{opacity:0},{opacity:1}],{duration:320,easing:"ease-out"});
    bones.forEach((el,i)=>el.animate([{opacity:.07},{opacity:.2},{opacity:.07}],{duration:1800,delay:Math.min(i,8)*120,iterations:Infinity,easing:"ease-in-out"}))}
  return {part,veil}};
const lift=()=>{for(const {veil} of covers)if(still.matches)veil.remove();else veil.animate([{opacity:1},{opacity:0}],{duration:200,fill:"forwards"}).finished.then(()=>veil.remove(),()=>veil.remove());covers=[];watching?.disconnect();watching=undefined};
const seen=(part)=>{const r=part.getBoundingClientRect();return r.bottom>innerHeight*.15&&r.top<innerHeight*.75};
let making="[]";
const make=(places)=>{
  const first=making==="[]";making=JSON.stringify(places);lift();
  const changing=parts(places);
  if(first&&changing.length&&!changing.some(seen))scrollTo({top:Math.max(0,scrollY+changing[0].getBoundingClientRect().top-innerHeight*.15),behavior:still.matches?"instant":"smooth"});
  covers=changing.map(cover);
  if(!covers.length)return;
  let width=innerWidth,height=document.body.scrollHeight,begun=false;
  watching=new ResizeObserver(()=>{if(!begun){begun=true;return}if(width!==innerWidth||height!==document.body.scrollHeight){width=innerWidth;height=document.body.scrollHeight;for(const {veil} of covers)veil.remove();covers=covers.map(({part})=>cover(part))}});
  watching.observe(document.body)};
const arrive=(places,y)=>{
  if(y)scrollTo({top:y,behavior:"instant"});
  const changed=parts(places);if(!changed.length)return;
  if(!changed.some(seen))scrollTo({top:Math.max(0,scrollY+changed[0].getBoundingClientRect().top-innerHeight*.15),behavior:"instant"});
  if(!still.matches)changed.forEach((part,i)=>part.animate([{opacity:0,translate:"0 16px"},{opacity:1,translate:"0 0"}],{duration:600,delay:200+i*120,easing:"cubic-bezier(0.2, 0.8, 0.2, 1)",fill:"backwards"}))};
addEventListener("message",(event)=>{
  if(event.origin!==editor||event.source!==parent||!event.data)return;
  const {duna,places,y}=event.data;if(!Array.isArray(places)||!places.every((place)=>typeof place==="string"))return;
  if(duna==="making"){if(JSON.stringify(places)!==making)make(places)}
  if(duna==="made")arrive(places,Number(y)||0)});
say();
}`;

/** Adds to the end of a page as it streams through. */
export const atTheEnd = (text: string) =>
  new TransformStream<Uint8Array, Uint8Array>({
    flush(controller) {
      controller.enqueue(new TextEncoder().encode(text));
    },
  });

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) => `&#${character.codePointAt(0)!.toString()};`,
  );
/** A plain page of Duna's own inside the frame. */
export const noticePage = (
  title: string,
  text: string,
  link?: { readonly href: string; readonly label: string },
) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${escape(title)}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 Geist,sans-serif">
<main style="max-width:28rem;padding:2rem;text-align:center"><h1 style="font-size:1.375rem;font-weight:600;margin:0 0 .5rem">${escape(title)}</h1>
<p style="margin:0">${escape(text)}</p>${
  link
    ? `<p><a href="${escape(link.href)}" target="_blank" rel="noopener" style="color:inherit">${escape(link.label)}</a></p>`
    : ""
}</main></body></html>`;

/**
 * Whether the club's site opens previews yet: its answer to the address must
 * be Duna's frame, not the live page. A site that can't be reached now isn't
 * held against it.
 */
export async function opensPreviews(
  address: string,
  ask: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const answer = await ask(address, {
      headers: { accept: "text/html" },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return !answer.ok || (await answer.text()).includes("/site-editor/");
  } catch {
    return true;
  }
}
