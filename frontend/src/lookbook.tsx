import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { api, type Product } from './data'
import { Empty, Grid, Loading, Meta, Photo, Reveal, SectionTitle, StatusMessage } from './ui'

export type Look={id:number;slug:string;title:string;description:string;cover:string;published:boolean;display_order:number}
type LookDetail=Look&{products:Product[]}

export default function Lookbook(){
  const query=useQuery({queryKey:['lookbooks'],queryFn:()=>api<Look[]>('/lookbooks')})
  return <><Meta title="Lookbook" description="Explore styled outfits and shop the looks from The Devil Store."/>
    <div className="page-hero"><div className="shell"><div className="eyebrow">THE DEVIL STORE</div><h1>LOOKBOOK</h1><p>Styled looks from The Devil Store. Explore the layers, proportions, and pieces behind each outfit.</p></div></div>
    <section className="shell section">{query.isLoading?<Loading/>:query.error?<StatusMessage error={query.error}/>:query.data?.length
      ?<div className="lookbook-grid">{query.data.map(look=><Reveal key={look.id}><article className="lookbook-entry">
        <Link to={'/lookbook/'+look.slug} className="lookbook-cover" aria-label={look.title}><Photo src={look.cover} alt={look.title} sizes="(max-width: 740px) 94vw, 46vw"/></Link>
        <h2><Link to={'/lookbook/'+look.slug}>{look.title}</Link></h2>
        <p>{look.description}</p>
        <Link className="text-link" to={'/lookbook/'+look.slug+'#shop-the-look'}>SHOP THIS LOOK <ArrowUpRight size={16}/></Link>
      </article></Reveal>)}</div>
      :<Empty title="NO LOOKS PUBLISHED" body="Explore the current collection."/>}</section>
  </>
}

export function LookbookDetail(){
  const {slug}=useParams()
  const {hash}=useLocation()
  const query=useQuery({queryKey:['lookbooks',slug],queryFn:()=>api<LookDetail>('/lookbooks/'+encodeURIComponent(slug??'')),retry:false})
  useEffect(()=>{
    if(query.data&&hash==='#shop-the-look')document.getElementById('shop-the-look')?.scrollIntoView()
  },[hash,query.data])
  if(query.isLoading)return <div className="shell section"><Loading/></div>
  if(!query.data)return <Empty level={1} title="LOOK UNAVAILABLE" body="Browse the latest looks." to="/lookbook" action="VIEW LOOKBOOK"/>
  const look=query.data
  return <><Meta title={look.title} description={look.description} image={look.cover}/>
    <section className="lookbook-hero shell section">
      <div><Link className="text-link" to="/lookbook"><ArrowLeft size={15}/> BACK TO LOOKBOOK</Link>
        <h1>{look.title}</h1><p>{look.description}</p>
        {!!look.products.length&&<a className="btn light" href="#shop-the-look">SHOP THIS LOOK <ArrowUpRight size={17}/></a>}
      </div>
      <Reveal className="lookbook-cover"><Photo eager priority src={look.cover} alt={look.title} sizes="(max-width: 740px) 94vw, 55vw"/></Reveal>
    </section>
    <section className="shell section lookbook-products" id="shop-the-look">
      <SectionTitle title="SHOP THIS LOOK"/>
      {look.products.length?<Grid items={look.products}/>:<Empty title="PIECES UNAVAILABLE" body="Explore the current collection."/>}
    </section>
  </>
}

