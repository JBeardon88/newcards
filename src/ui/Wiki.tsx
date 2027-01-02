import { useEffect, useState } from "react";
import { searchWiki, wikiById, wikiHref, wikiIdFromHash } from "../wiki/pages";

function Link({id}:{id:string}) {
  return <a href={wikiHref(id)}>{wikiById[id]?.title ?? id}</a>;
}
const nav = [
  {name:"Wiki", ids:["home","design-philosophy","rules"]},
  {name:"World", ids:["lore","sets","card-index"]},
];
export function Wiki() {
  const [id,setId]=useState(()=>wikiIdFromHash(location.hash)??"home");
  const [query,setQuery]=useState("");
  useEffect(()=>{
    const changed=()=>{setId(wikiIdFromHash(location.hash)??"home");setQuery("");};
    window.addEventListener("hashchange",changed);
    return ()=>window.removeEventListener("hashchange",changed);
  },[]);
  const page=wikiById[id];
  const results=searchWiki(query);
  const backlinks=page ? Object.values(wikiById).filter(p=>p.id!==id && p.sections.some(s=>s.links?.includes(id))) : [];
  return <section className="wiki-shell" aria-label="Newcards Wiki" onClick={e=>{if ((e.target as HTMLElement).closest("a[href^=\"#wiki/\"]")) setQuery("");}}>
    <div className="wiki-top">
      <div><span className="wiki-kicker">NEWCARDS REFERENCE</span><h1><Link id="home"/></h1></div>
      <label className="wiki-search">Search wiki<input type="search" value={query} placeholder="Find pages or cards" onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    <div className="wiki-layout">
      <aside className="wiki-nav" aria-label="Wiki navigation">
        {nav.map(g=><div key={g.name}><h2>{g.name}</h2><ul>{g.ids.map(link=><li key={link}><a href={wikiHref(link)} aria-current={id===link?"page":undefined}>{wikiById[link].title}</a></li>)}</ul></div>)}
        <p>Versioned reference · content maintained in the project source.</p>
      </aside>
      <article className="wiki-article">
        {query.trim() ? <><h2>Search results</h2><p>{results.length} pages found for “{query}”.</p><ul className="wiki-results">{results.map(p=><li key={p.id}><Link id={p.id}/><small>{p.category} · {p.intro}</small></li>)}</ul></> : page ? <>
        <div className="wiki-breadcrumb"><Link id="home"/> {page.id!=="home"&&<> / {page.category} / {page.title}</>}</div>
        <h2 className="wiki-title">{page.title}</h2>
        {page.status && <p className="wiki-stub">{page.status}</p>}
        <p>{page.intro}</p>
        {page.sections.length>1&&<nav className="wiki-contents" aria-label="Article contents"><b>Contents</b><ol>{page.sections.map((s,i)=><li key={s.title}><button type="button" onClick={()=>document.getElementById("wiki-section-"+i)?.scrollIntoView({behavior:"smooth",block:"start"})}>{s.title}</button></li>)}</ol></nav>}
        {page.sections.map((s,i)=><section className="wiki-section" key={s.title} id={"wiki-section-"+i}><h3>{s.title}</h3>{s.text?.map(t=><p key={t}>{t}</p>)}{s.links&&<ul>{s.links.map(link=><li key={link}><Link id={link}/></li>)}</ul>}</section>)}
        <footer className="wiki-categories">Category: {page.category}{backlinks.length>0&&<details><summary>Pages linking here ({backlinks.length})</summary><ul>{backlinks.map(p=><li key={p.id}><Link id={p.id}/></li>)}</ul></details>}</footer>
        </> : <><h2>Page not found</h2><p>This article does not exist yet. <Link id="home"/></p></>}
      </article>
    </div>
  </section>;
}
