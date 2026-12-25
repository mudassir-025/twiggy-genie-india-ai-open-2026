import type { CSSProperties } from "react";
const paths:Record<string,React.ReactNode> = {
  mic:<><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/></>,
  volume:<><path d="M3 9h4l5-5v16l-5-5H3Z"/><path d="M16 8q5 4 0 8m3-11q8 7 0 14"/></>,
  spark:<><path d="m12 2 2.3 7.7L22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3L12 2Z"/><path d="m19 2 .8 2.2L22 5l-2.2.8L19 8l-.8-2.2L16 5l2.2-.8L19 2Z"/></>,
  grid:<><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  bag:<><path d="M4 8h16l1 13H3L4 8Z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/></>,
  user:<><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  clock:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  plug:<><path d="m8 3 2 5m6-8 2 5M6 10l14-5 1 4-2 5-8 3-4-3-1-4Zm6 7 2 5"/></>,
  leaf:<><path d="M20 3C8 3 3 8 5 15c2 6 12 7 15-12Z"/><path d="M3 21c4-8 8-11 13-14"/></>,
  fire:<path d="M12 22c-5 0-8-3-8-8 0-4 3-7 6-10 0 4 2 5 3 6 2-2 3-5 3-8 5 5 6 10 5 14-1 4-4 6-9 6Z"/>,
  wallet:<><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18m-6 5h6"/></>,
  shield:<><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m8 12 3 3 5-6"/></>,
  arrow:<><path d="M5 12h14m-6-6 6 6-6 6"/></>,
  up:<><path d="M12 19V5m-6 6 6-6 6 6"/></>,
  plus:<path d="M12 5v14M5 12h14"/>,
  close:<path d="m6 6 12 12M18 6 6 18"/>,
  check:<path d="m4 12 5 5L20 6"/>,
  copy:<><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3"/></>,
  bowl:<><path d="M3 12h18c-1 6-4 9-9 9s-8-3-9-9Zm3 0c0-2 2-4 4-4s3 1 4 2c2-2 5-1 7 2"/><path d="M9 3c-2 2 2 3 0 5m6-6c-2 2 2 3 0 5"/></>,
  search:<><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></>,
  logout:<><path d="M10 4H5v16h5m4-12 4 4-4 4m-6-4h10"/></>,
};
export function Icon({name,size=20,style}:{name:string;size?:number;style?:CSSProperties}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>{paths[name] ?? paths.spark}</svg>;
}
export function MealArt() {
  const bits = Array.from({length:35},(_,i) => {
    const angle = i*2.39996, radius = 13+Math.sqrt(i/35)*54;
    return { x:110+Math.cos(angle)*radius, y:110+Math.sin(angle)*radius, rot:i*37 };
  });
  return <svg className="meal-art" viewBox="0 0 240 230" aria-hidden="true">
    <g fill="none" stroke="#577b62" strokeWidth="1.4" opacity=".7">
      <path d="M12 57c15-25 29-36 53-41M15 58c2-13 1-23-3-31 12 7 18 15 16 22m4-13c-1-10 0-17 5-25 6 8 7 16 4 22m5-7c7-10 15-15 25-17-3 10-11 16-25 17"/>
      <path d="M172 205c23-4 41-18 51-39m-41 36c13 2 22 0 31-5-8-5-17-6-26-3m17-13c10-2 17-7 22-15-10-1-16 3-22 15"/>
    </g>
    <circle cx="111" cy="115" r="87" fill="#7c9a76" opacity=".22"/>
    <circle cx="108" cy="109" r="87" fill="#f9f4df" stroke="#50715a" strokeWidth="2"/>
    <circle cx="108" cy="109" r="75" fill="#e6d8b6" stroke="#9caa83" strokeWidth="1.5"/>
    <circle cx="108" cy="109" r="67" fill="#e49a48"/>
    {bits.map((b,i) => <g key={i} transform={`translate(${b.x-2} ${b.y-1}) rotate(${b.rot})`}>
      <ellipse rx={i%3===0?7:5} ry="2.4" fill={["#f6ce76","#f3e0a2","#b95e30","#e8b35a"][i%4]}/>
    </g>)}
    {[0,1,2,3,4,5,6].map((n) => <g key={n} transform={`translate(${70+n*12} ${83+(n%3)*17}) rotate(${n*49})`}>
      <path d="M0 0q-8-10-15-3 7 8 15 3Z" fill="#507b47"/><path d="M0 0q5-12 13-8-1 8-13 8Z" fill="#72934f"/>
    </g>)}
    <g transform="translate(146 67) rotate(22)"><path d="M-11 0a12 12 0 0 1 24 0Z" fill="#eac83b" stroke="#a49238"/><path d="m0 0-6-8m7 8 5-9" stroke="#fff1a0"/></g>
    <g stroke="#587359" strokeWidth="2.6" fill="none" strokeLinecap="round" transform="translate(207 63) rotate(15)">
      <path d="M0 0v19m5-19v19m5-19v19M0 12q5 9 10 0M5 19v43"/>
    </g>
    <path d="m29 144 2.5 6.5L38 153l-6.5 2.5L29 162l-2.5-6.5L20 153l6.5-2.5Z" fill="#b86d3b"/>
  </svg>;
}
