import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Star } from 'lucide-react'
import { api, type Banner, type Product, type Storefront } from './data'
import { Grid, Loading, Mark, Meta, Photo, photoSizes, Reveal, SectionTitle, StatusMessage } from './ui'
import { duration, easeOut, riseIn } from './motion-system'

const defaultHero={eyebrow:'THE AFTER DARK COLLECTION',title:'NOT MADE TO FOLLOW.',subtitle:'Define your own uniform.',image:'/images/hero.webp',link:'/collections/after-dark'}
const categories=[
  {name:'MEN',href:'/men',image:'/images/men.webp'},
  {name:'WOMEN',href:'/women',image:'/images/women.webp'},
  {name:'UNISEX',href:'/unisex',image:'/images/unisex.webp'}
]
export const useStorefront=()=>useQuery({queryKey:['storefront'],queryFn:()=>api<Storefront>('/storefront'),staleTime:60_000})
export function Newsletter({compact=false}:{compact?:boolean}){
  const [email,setEmail]=useState(''),[state,setState]=useState(''),[busy,setBusy]=useState(false)
  return <form className={'newsletter-form '+(compact?'compact':'')} onSubmit={async e=>{
    e.preventDefault();setBusy(true);setState('')
    try{await api('/newsletter','POST',{email});setState('You’re on the list.');setEmail('')}
    catch(error){setState(error instanceof Error?error.message:'Please try again.')}
    finally{setBusy(false)}
  }}><label className="sr-only" htmlFor={compact?'footer-email':'newsletter-email'}>Your email address</label><div><input id={compact?'footer-email':'newsletter-email'} placeholder="Your email address" type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/><button aria-label="Subscribe to the newsletter" disabled={busy}>{compact?<ArrowRight size={18}/>:'SUBSCRIBE'}</button></div>{state&&<motion.p role="status" initial={{opacity:0}} animate={{opacity:1}}>{state}</motion.p>}</form>
}
function Campaign({banner,featured=false}:{banner:Banner;featured?:boolean}){
  return <Reveal className={'campaign '+(featured?'featured-campaign':'')}>
    <Photo src={featured&&banner.image==='/images/unisex.webp'?'/images/featured-wide.webp':banner.image}/>
    <Reveal className="campaign-content"><div className="eyebrow">{banner.eyebrow}</div><h2>{banner.title}</h2><p>{banner.subtitle}</p><Link className="btn light" to={banner.link}>EXPLORE COLLECTION <ArrowUpRight size={17}/></Link></Reveal>
  </Reveal>
}
function EditShelf({edit,title,label,to,carousel=false}:{edit:string;title:string;label:string;to:string;carousel?:boolean}){
  const query=useQuery({queryKey:['home-edit',edit],queryFn:()=>api<{items:Product[]}>('/products?edit='+edit+'&limit=8')})
  const [page,setPage]=useState(0)
  const items=query.data?.items??[]
  return <section className="shell section" id={edit==='new'?'new-arrivals':undefined}><Reveal><SectionTitle title={title} label={label} to={to}/>
    {query.isLoading?<Loading/>:query.error?<StatusMessage error={query.error}/>:<Grid items={items.slice(page*4,page*4+4)}/>}
    {carousel&&items.length>4&&<div className="carousel-controls"><button className="icon" aria-label="Previous products" onClick={()=>setPage(0)} disabled={page===0}><ArrowLeft/></button><button className="icon" aria-label="Next products" onClick={()=>setPage(1)} disabled={page===1}><ArrowRight/></button></div>}
  </Reveal></section>
}
export default function Home(){
  const {data}=useStorefront()
  const hero=data?.banners.hero??defaultHero
  const reviews=data?.testimonials??[]
  const [review,setReview]=useState(0)
  const testimonial=reviews[review]
  const reduced=useReducedMotion()
  return <>
    <Meta title="The Devil Store | Independent Streetwear"/>
    {(!data||data.banners.hero)&&<section className="hero">
      <motion.div className="hero-image" initial={reduced?false:{scale:1.065,opacity:.7}} animate={{scale:1,opacity:1}} transition={{duration:duration.campaign,ease:easeOut}}><Photo eager priority src={hero.image} mobileSrc={hero.image==='/images/hero.webp'?'/images/hero-mobile.webp':undefined} alt="Two models in black streetwear against a brutalist backdrop"/></motion.div>
      <div className="hero-shade"/>
      <div className="hero-content shell">
        <p className="eyebrow hero-eyebrow hero-enter"><span/>{hero.eyebrow}</p>
        <h1>{hero.title==='NOT MADE TO FOLLOW.'?<><span className="hero-enter hero-line-one">NOT MADE</span><span className="hero-enter hero-line-two">TO FOLLOW<span className="accent">.</span></span></>:<span className="hero-enter hero-custom-title">{hero.title}</span>}</h1>
        <p className="hero-subtitle hero-enter">{hero.subtitle}</p>
        <div className="hero-buttons hero-enter"><Link to="/men" className="btn light">SHOP MEN <ArrowUpRight size={17}/></Link><Link to="/women" className="btn outline">SHOP WOMEN <ArrowUpRight size={17}/></Link></div>
      </div>
      <a className="hero-scroll" href="#categories"><ArrowDown size={17} aria-hidden="true"/> <span>SCROLL TO EXPLORE</span></a>
      <Link to={hero.link} className="hero-index"><i/> EXPLORE THE COLLECTION <ArrowUpRight size={14}/></Link>
    </section>}
    <section id="categories" className="shell section category-section"><Reveal><SectionTitle title="SHOP BY CATEGORY" label="FIND YOUR FIT"/>
      <motion.div className="category-grid" initial={reduced?false:'hidden'} whileInView="visible" viewport={{once:true,amount:.18}} variants={{hidden:{},visible:{transition:{staggerChildren:.1}}}}>
        {categories.map(category=><motion.div key={category.name} variants={{hidden:{opacity:.34,y:18},visible:riseIn}} transition={{duration:duration.reveal,ease:easeOut}}>
          <Link to={category.href} className="category-card"><Photo sizes={photoSizes.category} src={category.image} alt={category.name.toLowerCase()+' streetwear'}/><div><h3>{category.name}</h3><span className="circle-arrow"><ArrowUpRight/></span></div></Link>
        </motion.div>)}
      </motion.div>
    </Reveal></section>
    <EditShelf edit="new" title="NEW ARRIVALS" label="THE LATEST DROP" to="/new-arrivals"/>
    {data?.banners.editorial&&<Campaign banner={data.banners.editorial}/>}
    <EditShelf edit="bestsellers" title="BEST SELLERS" label="THE REPEAT OFFENDERS" to="/best-sellers" carousel/>
    <Reveal className="statement"><Mark/><p className="eyebrow">THE DEVIL STORE</p><h2>DRESS LIKE<br/>YOU MEAN IT<span className="accent">.</span></h2><p>Independent streetwear for people who dress on their own terms.</p><Link className="text-link" to="/about">OUR STORY <ArrowUpRight size={16}/></Link></Reveal>
    {data?.banners.featured&&<Campaign banner={data.banners.featured} featured/>}
    {testimonial&&<section className="section shell testimonials"><SectionTitle title="WORD ON THE STREET" label="CUSTOMER REVIEWS"/><div className="testimonial"><div className="stars">{Array.from({length:testimonial.rating},(_,i)=><Star key={i} size={17} fill="currentColor"/>)}</div><blockquote>“{testimonial.body}”</blockquote><p>{testimonial.name} · {testimonial.product}</p><div className="carousel-controls"><button className="icon" aria-label="Previous testimonial" onClick={()=>setReview((review+reviews.length-1)%reviews.length)}><ArrowLeft/></button><button className="icon" aria-label="Next testimonial" onClick={()=>setReview((review+1)%reviews.length)}><ArrowRight/></button></div></div></section>}
    <section className="newsletter"><div className="shell newsletter-content"><div><div className="eyebrow">THE DEVIL LIST</div><h2>GET IN ON THE DROP.</h2><p>Early access to new releases and collection updates.</p></div><Newsletter/></div></section>
  </>
}

