"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Icon, MealArt } from "./icons";
import type { AgentEvent, AgentState } from "@/lib/agent";
import type { Dish, Profile } from "@/lib/types";

type Tab = "Genie chat" | "Explore menus" | "Orders" | "Profile";
type CartItem = Dish & { quantity:number; restaurant_name:string; eta:number };
type Cart = { items:CartItem[]; total:number };
type Message = { role:"user"|"genie"; text:string; tools?:Extract<AgentEvent,{type:"tool"}>[] };
type Restaurant = { id:string; name:string; cuisine:string; rating:number; min_eta:number|null; matching_dishes:Dish[] };
type Order = { order_id:string; status:string; total:number; created_at:number; items:CartItem[] };
type SpeechInput = {
  lang:string; interimResults:boolean;
  onresult:((event:{results:{[index:number]:{[index:number]:{transcript:string}}}})=>void)|null;
  onerror:((event:{error:string})=>void)|null; onend:(()=>void)|null;
  start:()=>void; stop:()=>void;
};
const nav: { label:Tab; icon:string }[] = [
  { label:"Genie chat",icon:"spark" }, { label:"Explore menus",icon:"grid" }, { label:"Orders",icon:"bag" }, { label:"Profile",icon:"user" },
];
const suggestions = [
  { icon:"fire", title:"Something spicy", text:"Order something spicy under ₹300 in 30 minutes", color:"peach" },
  { icon:"leaf", title:"Jain-friendly lunch", text:"Get me a light Jain lunch", color:"sage" },
  { icon:"wallet", title:"On a budget", text:"Order vegetarian food under ₹250", color:"sand" },
  { icon:"clock", title:"Quick delivery", text:"Find food that arrives within 25 minutes", color:"lilac" },
];
const emptyCart:Cart = { items:[], total:0 };
async function api(path:string, method="GET", data?:unknown) {
  const response = await fetch(`/api/${path}`,{ method, headers:{"Content-Type":"application/json"}, ...(data !== undefined ? {body:JSON.stringify(data)} : {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}
export default function Home() {
  const [tab,setTab] = useState<Tab>("Genie chat");
  const [profile,setProfile] = useState<Profile|null>(null);
  const [cart,setCart] = useState<Cart>(emptyCart);
  const [messages,setMessages] = useState<Message[]>([]);
  const [agentState,setAgentState] = useState<AgentState>({});
  const [input,setInput] = useState("");
  const [busy,setBusy] = useState(false);
  const [modal,setModal] = useState<"auth"|"connect"|null>(null);
  const [authMode,setAuthMode] = useState<"login"|"signup">("login");
  const [notice,setNotice] = useState("");
  const [restaurants,setRestaurants] = useState<Restaurant[]>([]);
  const [menu,setMenu] = useState<{ name:string; dishes:(Dish & {eta:number})[] }|null>(null);
  const [orders,setOrders] = useState<Order[]>([]);
  const [query,setQuery] = useState("");
  const [connection,setConnection] = useState("");
  const [tracking,setTracking] = useState("");
  const [trackingStatus,setTrackingStatus] = useState("");
  const [voice,setVoice] = useState(false);
  const [listening,setListening] = useState(false);
  const speechRef = useRef<SpeechInput|null>(null);
  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const showNotice = useCallback((message:string) => { setNotice(message); },[]);
  useEffect(() => { if (notice) { const timer=setTimeout(()=>setNotice(""),4500); return ()=>clearTimeout(timer); } },[notice]);
  const refreshCart = useCallback(async () => { try { setCart(await api("cart")); } catch { setCart(emptyCart); } },[]);
  useEffect(() => {
    api("profile").then(r=>{ setProfile(r.profile); void refreshCart(); }).catch(()=>{});
  },[refreshCart]);
  useEffect(() => { if (messages.length) end.current?.scrollIntoView({ behavior:"smooth", block:"nearest" }); },[messages]);
  useEffect(() => {
    if (!tracking) return;
    const events = new EventSource(`/api/order-events?order_id=${encodeURIComponent(tracking)}`);
    events.addEventListener("status",event=>{
      const data=JSON.parse((event as MessageEvent).data);
      setTrackingStatus(data.status);
      if (["DELIVERED","CANCELLED"].includes(data.status)) events.close();
    });
    return ()=>events.close();
  },[tracking]);
  const ensureProfile = async () => {
    if (profile) return profile;
    const r = await api("auth/demo","POST",{});
    setProfile(r.profile); return r.profile as Profile;
  };
  const loadRestaurants = useCallback(async (q="") => {
    await ensureProfile();
    const r = await api(`restaurants?limit=30${q ? `&query=${encodeURIComponent(q)}` : ""}`);
    setRestaurants(r.restaurants);
  // Profile changes should refresh the catalogue.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[profile]);
  useEffect(() => {
    if (tab === "Explore menus") { setMenu(null); loadRestaurants().catch(e=>showNotice(e.message)); }
  },[tab,loadRestaurants,showNotice]);
  useEffect(() => {
    if (tab !== "Orders" || !profile) return;
    const load = () => api("orders").then(r=>setOrders(r.orders)).catch(e=>showNotice(e.message));
    void load(); const timer=setInterval(load,5000); return ()=>clearInterval(timer);
  },[tab,profile,showNotice]);
  async function send(text:string) {
    text=text.trim(); if (!text || busy) return;
    setInput(""); setTab("Genie chat"); setBusy(true);
    setMessages(m=>[...m,{role:"user",text},{role:"genie",text:"",tools:[]}]);
    try {
      await ensureProfile();
      const res = await fetch("/api/chat",{ method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({text,state:agentState}) });
      if (!res.ok || !res.body) { const r=await res.json(); throw new Error(r.error || "Chat unavailable."); }
      const reader=res.body.getReader(), decoder=new TextDecoder(); let buffer="", spoken="";
      const consume = (line:string) => {
        if (!line.trim()) return;
        const ev=JSON.parse(line) as AgentEvent;
        if (ev.type==="text") spoken+=ev.text;
        if (ev.type==="tool" && ev.name==="place_order") {
          const order=ev.result as {order_id?:string};
          if (order.order_id) { setTrackingStatus("PLACED"); setTracking(order.order_id); }
        }
        if (ev.type === "state") setAgentState(ev.state);
        if (ev.type === "tool" || ev.type === "text" || ev.type === "error") {
          setMessages(m=>m.map((x,i)=>i!==m.length-1 ? x : { ...x,
            text:x.text+(ev.type==="text" || ev.type==="error" ? ev.text : ""),
            tools:ev.type==="tool" ? [...(x.tools??[]),ev] : x.tools }));
        }
      };
      while (true) {
        const {done,value}=await reader.read(); if (done) break;
        buffer+=decoder.decode(value,{stream:true}); const lines=buffer.split("\n"); buffer=lines.pop() ?? ""; lines.forEach(consume);
      }
      buffer+=decoder.decode(); if (buffer.trim()) consume(buffer);
      if (voice && spoken && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(spoken));
      }
      await refreshCart();
    } catch(e) {
      const message=e instanceof Error ? e.message : "Request failed.";
      setMessages(m=>m.map((x,i)=>i===m.length-1 ? {...x,text:message} : x));
    } finally { setBusy(false); }
  }
  async function addDish(id:string) {
    try { const c=await api("cart","POST",{dish_id:id,quantity:1}); setCart(c); setAgentState({}); showNotice("Added to your cart."); }
    catch(e) { showNotice((e as Error).message); }
  }
  function listen() {
    if (listening) { speechRef.current?.stop(); return; }
    const w=window as unknown as {SpeechRecognition?:new()=>SpeechInput; webkitSpeechRecognition?:new()=>SpeechInput};
    const Recognition=w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Recognition) { showNotice("Voice input is unavailable in this browser. Try Chrome or type your request."); return; }
    const recognition=new Recognition();
    recognition.lang="en-IN"; recognition.interimResults=false;
    recognition.onresult=e=>setInput(e.results[0][0].transcript);
    recognition.onerror=e=>showNotice(`Voice input stopped: ${e.error}`);
    recognition.onend=()=>setListening(false);
    speechRef.current=recognition;
    try { recognition.start(); setListening(true); setVoice(true); }
    catch { showNotice("Could not start the microphone."); setListening(false); }
  }
  async function changeQty(id:string,q:number) {
    try { setCart(await api("cart","PATCH",{dish_id:id,quantity:q})); setAgentState({}); }
    catch(e) { showNotice((e as Error).message); }
  }
  async function openMenu(id:string) {
    try { const r=await api(`menus/${id}`); setMenu({name:r.restaurant.name,dishes:r.dishes}); }
    catch(e) { showNotice((e as Error).message); }
  }
  async function connect() {
    try { await ensureProfile(); const r=await api("auth/connection-token","POST",{}); setConnection(r.token); setModal("connect"); }
    catch(e) { showNotice((e as Error).message); }
  }
  async function authSubmit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form=new FormData(e.currentTarget);
    try {
      const data = authMode==="login" ? {email:form.get("email"),password:form.get("password")} :
        {email:form.get("email"),password:form.get("password"),name:form.get("name"),city:form.get("city"),diet:form.get("diet"),allergens:[],budget:500};
      const r=await api(`auth/${authMode}`,"POST",data);
      setProfile(r.profile); setModal(null); setMessages([]); setAgentState({}); setTab("Genie chat"); await refreshCart(); showNotice("Signed in.");
    } catch(e) { showNotice((e as Error).message); }
  }
  async function saveProfile(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f=new FormData(e.currentTarget);
    try {
      await ensureProfile();
      const r=await api("profile","PATCH",{city:f.get("city"),address:f.get("address"),diet:f.get("diet"),
        allergens:String(f.get("allergens")).split(",").map(s=>s.trim()).filter(Boolean),budget:Number(f.get("budget")),
        ...(f.get("lat") && f.get("lng") ? {lat:Number(f.get("lat")),lng:Number(f.get("lng"))} : {}) });
      setProfile(r.profile); setAgentState({}); showNotice("Profile saved.");
    } catch(e) { showNotice((e as Error).message); }
  }
  async function signOut() {
    try { await api("auth/logout","POST",{}); setProfile(null); setCart(emptyCart); setMessages([]); setAgentState({}); setTab("Genie chat"); showNotice("Signed out."); }
    catch(e) { showNotice((e as Error).message); }
  }
  async function copy(text:string) { try { await navigator.clipboard.writeText(text); showNotice("Copied to clipboard."); } catch { showNotice("Copy is unavailable in this browser."); } }
  const cityOptions = ["Bengaluru","Mumbai","Delhi","Hyderabad","Chennai","Pune"];
  const dietOptions = <><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option></>;
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Icon name="bowl" size={28}/></div><div><strong>Twiggy</strong><span>GENIE</span></div></div>
      <div className="side-caption">WORKSPACE</div>
      <nav className="navigation">{nav.map(n=><button key={n.label} className={tab===n.label?"nav-active":""} onClick={()=>setTab(n.label)}><Icon name={n.icon}/><span>{n.label}</span></button>)}</nav>
      <div className="side-bottom">
        <button className="mcp-card" onClick={connect}><div className="mcp-icon"><Icon name="plug" size={19}/></div><div><b>Connect MCP</b><small>For AI assistants</small></div><Icon name="arrow" size={16}/></button>
        <button className="account" onClick={()=>profile && profile.name!=="Guest" ? setTab("Profile") : (setAuthMode("login"),setModal("auth"))}>
          <div className="avatar">{profile && profile.name!=="Guest" ? profile.name[0].toUpperCase() : "G"}</div>
          <div><b>{profile?.name || "Guest workspace"}</b><small>{profile?.name && profile.name!=="Guest" ? "Your account" : "Sign in or create account"}</small></div>
        </button>
      </div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><b>{tab}</b></div>
        <div className="top-status"><span className="status-dot"/> Commerce online</div></header>
      <div className="workspace">
        <section className="content">
          {tab==="Genie chat" && <>
            {messages.length===0 ? <>
              <div className="hero"><div className="hero-copy"><div className="eyebrow"><Icon name="spark" size={15}/> YOUR FOOD ASSISTANT</div>
                <h1>What are we eating today?</h1><p>Discover meals, build your cart and order safely with Genie.</p></div><MealArt/></div>
              <div className="section-heading"><div><div className="overline">GET STARTED</div><h2>Try asking Genie</h2></div></div>
              <div className="suggestions">{suggestions.map(s=><button className="suggestion" key={s.title} onClick={()=>void send(s.text)} disabled={busy}>
                <span className={`suggest-icon ${s.color}`}><Icon name={s.icon} size={22}/></span><span className="suggest-copy"><b>{s.title}</b><small>{s.text}</small></span><Icon name="arrow" size={17}/></button>)}</div>
            </> : <div className="conversation">
              <div className="conversation-head"><div className="overline">GENIE CHAT</div><h2>Your conversation</h2></div>
              {messages.map((m,i)=><div key={i} className={`message ${m.role}`}>
                <div className="message-label">{m.role==="genie" ? <><Icon name="spark" size={15}/> Genie</> : "You"}</div>
                {!!m.tools?.length && <details className="trace"><summary><Icon name="plug" size={14}/> {m.tools.length} tool {m.tools.length===1?"call":"calls"}</summary>
                  {m.tools.map((t,j)=><div className="trace-entry" key={j}><b>{t.name}</b><span>{t.ms} ms</span><pre>{JSON.stringify({input:t.args,output:t.result},null,2).slice(0,3500)}</pre></div>)}</details>}
                <div className="message-text">{m.text || (busy && i===messages.length-1 ? "Working…" : "")}</div>
              </div>)}<div ref={end}/>
            </div>}
            {tracking && <div className="tracking-banner"><Icon name="clock" size={18}/><b>{tracking}</b><span>{trackingStatus.replaceAll("_"," ")}</span>
              <button onClick={()=>setTracking("")} aria-label="Dismiss tracking"><Icon name="close" size={16}/></button></div>}
            <form className="composer" onSubmit={e=>{e.preventDefault();void send(input);}}>
              <div className="composer-row"><Icon name="spark" size={21}/><input ref={inputRef} value={input} onChange={e=>setInput(e.target.value)} placeholder="Ask Genie for a meal…" maxLength={1000} disabled={busy}/>
                <button type="button" className={`voice-button ${listening?"listening":""}`} onClick={listen} aria-label={listening?"Stop listening":"Use microphone"} title={listening?"Stop listening":"Use microphone"}><Icon name="mic" size={18}/></button>
                <button className="send" disabled={busy || !input.trim()} aria-label="Send message"><Icon name="up" size={20}/></button></div>
              <div className="composer-foot"><Icon name="shield" size={14}/> Dietary and allergen checks are applied to every order.
                <button type="button" className={`voice-toggle ${voice?"on":""}`} onClick={()=>{setVoice(!voice); if (voice && "speechSynthesis" in window) window.speechSynthesis.cancel();}} aria-pressed={voice}><Icon name="volume" size={14}/> Voice {voice?"on":"off"}</button></div>
            </form>
          </>}
          {tab==="Explore menus" && <div className="page-panel">
            <div className="overline">CATALOGUE</div><h1>{menu ? menu.name : "Explore menus"}</h1>
            {menu ? <><button className="text-button" onClick={()=>setMenu(null)}>← All restaurants</button><div className="menu-list">{menu.dishes.map(d=><div className="menu-row" key={d.id}><div><b>{d.name}</b><small>₹{d.price} · {d.eta} min · Spice {d.spice_level}/5</small></div><button className="small-button" onClick={()=>void addDish(d.id)}>Add <Icon name="plus" size={15}/></button></div>)}</div></> :
              <><form className="search-form" onSubmit={e=>{e.preventDefault();void loadRestaurants(query).catch(err=>showNotice(err.message));}}><Icon name="search"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search dishes or cuisine"/><button className="small-button">Search</button></form>
              <div className="menu-list">{restaurants.map(r=><button className="menu-row restaurant-row" key={r.id} onClick={()=>void openMenu(r.id)}><div><b>{r.name}</b><small>{r.cuisine} · ★ {r.rating} · from {r.min_eta} min</small></div><Icon name="arrow"/></button>)}</div></>}
          </div>}
          {tab==="Orders" && <div className="page-panel"><div className="overline">ORDER HISTORY</div><h1>Your orders</h1>
            {!orders.length ? <div className="empty-page"><Icon name="bag" size={36}/><p>No orders yet.</p><button className="small-button" onClick={()=>setTab("Genie chat")}>Ask Genie</button></div> :
            <div className="menu-list">{orders.map(o=><div className="menu-row" key={o.order_id}><div><b>{o.order_id}</b><small>{o.items.map(i=>`${i.quantity} × ${i.name}`).join(", ")} · ₹{o.total}</small><small>{new Date(o.created_at).toLocaleString()}</small></div>
              <div className="order-actions"><span className="pill">{o.status.replaceAll("_"," ")}</span>{["PLACED","ACCEPTED","PREPARING"].includes(o.status) && <button className="text-button" onClick={()=>api(`orders/${o.order_id}`,"DELETE").then(()=>api("orders")).then(r=>setOrders(r.orders)).catch(e=>showNotice(e.message))}>Cancel</button>}</div></div>)}</div>}
          </div>}
          {tab==="Profile" && <div className="page-panel"><div className="overline">YOUR SETTINGS</div><h1>Food profile</h1>
            <p className="muted">These preferences apply to every cart and order.</p>
            <form className="settings-form" key={profile?.id ?? "guest"} onSubmit={saveProfile}>
              <label>City<select name="city" defaultValue={profile?.city ?? "Bengaluru"}>{cityOptions.map(c=><option key={c}>{c}</option>)}</select></label>
              <label>Delivery address<input name="address" defaultValue={profile?.address ?? ""} placeholder="Street and area"/></label>
              <label>Diet<select name="diet" defaultValue={profile?.diet ?? "veg"}>{dietOptions}</select></label>
              <label>Allergens to avoid<input name="allergens" defaultValue={profile?.allergens.join(", ") ?? ""} placeholder="e.g. peanut, dairy"/></label>
              <label>Default budget (₹)<input name="budget" type="number" min="1" max="100000" defaultValue={profile?.budget ?? 500} required/></label>
              <details><summary>Delivery coordinates</summary><p className="muted">Enter coordinates for distance-based estimates. The city centre is used by default.</p>
                <div className="form-pair"><label>Latitude<input name="lat" type="number" step="any" min="-90" max="90"/></label><label>Longitude<input name="lng" type="number" step="any" min="-180" max="180"/></label></div></details>
              <button className="primary">Save profile</button>
            </form>
            <div className="profile-actions">{profile && profile.name!=="Guest" ? <button className="text-button" onClick={()=>void signOut()}><Icon name="logout" size={16}/> Sign out</button> :
              <><button className="text-button" onClick={()=>{setAuthMode("signup");setModal("auth");}}>Create a permanent account</button>
              <button className="text-button" onClick={()=>{setAuthMode("login");setModal("auth");}}>Sign in</button></>}
              <button className="text-button" onClick={()=>void connect()}><Icon name="plug" size={16}/> Connect MCP</button></div>
          </div>}
        </section>
        <aside className="right-rail">
          <div className="cart-card"><div className="card-heading"><div className="heading-icon"><Icon name="bag" size={20}/></div><h2>Live cart</h2><span className="count">{cart.items.reduce((n,i)=>n+i.quantity,0)}</span></div>
            {!cart.items.length ? <div className="cart-empty"><div className="empty-icon"><Icon name="bag" size={33}/><span>✦</span></div><b>Your cart is empty</b><p>Ask Genie to find a meal and it will appear here.</p></div> :
              <div className="cart-items">{cart.items.map(i=><div className="cart-item" key={i.id}><b>{i.name}</b><small>{i.restaurant_name}</small><div className="qty-row"><span>₹{i.price*i.quantity}</span><div><button onClick={()=>void changeQty(i.id,i.quantity-1)}>−</button><b>{i.quantity}</b><button onClick={()=>void changeQty(i.id,i.quantity+1)}>+</button></div></div></div>)}</div>}
            <div className="cart-total"><span>Subtotal</span><b>₹{cart.total}</b></div>
            <button className="checkout" disabled={!cart.items.length || busy} onClick={()=>void send("checkout")}>Review in Genie <Icon name="arrow" size={17}/></button>
          </div>
          <div className="safety-card"><div className="safety-title"><span><Icon name="shield" size={19}/></span><b>Safety profile</b></div>
            <p>{profile ? `${profile.diet==="veg"?"Vegetarian":profile.diet==="nonveg"?"Non-vegetarian":profile.diet==="jain"?"Jain":"Eggetarian"} · ${profile.city}` : "Vegetarian · Bengaluru"}</p>
            <div className="safety-tags"><span><Icon name="wallet" size={13}/> ₹{profile?.budget ?? 500} budget</span><span><Icon name="shield" size={13}/> {profile?.allergens.length ?? 0} allergens</span></div>
            <button className="text-button" onClick={()=>setTab("Profile")}>Edit profile <Icon name="arrow" size={15}/></button>
          </div>
        </aside>
      </div>
    </main>
    {notice && <div className="toast" role="status">{notice}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><div className="modal" role="dialog" aria-modal="true">
      <button className="close" onClick={()=>setModal(null)} aria-label="Close"><Icon name="close"/></button>
      {modal==="auth" ? <><div className="overline">TWIGGY GENIE</div><h2>{authMode==="login"?"Sign in":"Create account"}</h2>
        <form className="settings-form" onSubmit={authSubmit}>
          {authMode==="signup" && <label>Name<input name="name" required/></label>}
          <label>Email<input name="email" type="email" required/></label><label>Password<input name="password" type="password" minLength={8} required/></label>
          {authMode==="signup" && <><label>City<select name="city">{cityOptions.map(c=><option key={c}>{c}</option>)}</select></label><label>Diet<select name="diet">{dietOptions}</select></label></>}
          <button className="primary">{authMode==="login"?"Sign in":"Create account"}</button>
        </form><button className="text-button" onClick={()=>setAuthMode(authMode==="login"?"signup":"login")}>{authMode==="login"?"Need an account? Sign up":"Already registered? Sign in"}</button></> :
        <><div className="overline">REMOTE TOOLS</div><h2>Connect an AI assistant</h2><p className="muted">Use this Streamable HTTP endpoint and bearer token in an MCP client. Keep the token private.</p>
          <label className="copy-field">Endpoint<code>{typeof window!=="undefined" ? window.location.origin : ""}/mcp</code></label>
          <label className="copy-field">Bearer token<code>{connection}</code></label>
          <button className="primary" onClick={()=>void copy(connection)}><Icon name="copy" size={16}/> Copy token</button></>}
    </div></div>}
  </div>;
}
