import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpRight } from 'lucide-react'
import { Heading, Result, Table, uploadImage, useAdmin, useWrite } from './admin-ui'
import { errorText, type Metadata } from './data'
import { useStorefront } from './home'
import { type Look } from './lookbook'
import { Photo, StatusMessage } from './ui'

type ProductOption={id:number;name:string;sku:string;active:boolean}
type AdminLook=Look&{products:ProductOption[]}

function useDebounced(query:string){
  const [value,setValue]=useState(query)
  useEffect(()=>{
    const timer=setTimeout(()=>setValue(query),250)
    return ()=>clearTimeout(timer)
  },[query])
  return value
}

function LookEditor({look}:{look?:AdminLook}){
  const navigate=useNavigate()
  const storefront=useStorefront()
  const [cover,setCover]=useState(look?.cover??'')
  const [products,setProducts]=useState(look?.products??[])
  const [search,setSearch]=useState('')
  const [uploading,setUploading]=useState(false)
  const [uploadError,setUploadError]=useState('')
  const q=useDebounced(search)
  const catalogue=useAdmin<ProductOption[]>('/products?q='+encodeURIComponent(q))
  const {write,error,busy}=useWrite()
  const available=(catalogue.data??[]).filter(product=>!products.some(selected=>selected.id===product.id))
  function move(index:number,direction:number){
    const ordered=[...products],target=index+direction
    ;[ordered[index],ordered[target]]=[ordered[target],ordered[index]]
    setProducts(ordered)
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    const path='/lookbooks'+(look?'/'+look.id:'')
    const saved=await write<AdminLook>(path,look?'PUT':'POST',{
      title:form.get('title'),slug:form.get('slug'),description:form.get('description'),
      display_order:Number(form.get('display_order')),published:form.has('published'),cover,
      product_ids:products.map(product=>product.id),
    })
    if(saved)navigate('/admin/lookbooks')
  }
  return <>
    <Heading title={look?'Edit lookbook':'Create lookbook'}><Link className="btn outline" to="/admin/lookbooks">BACK TO LOOKBOOKS</Link></Heading>
    <form className="panel form-stack" onSubmit={save}>
      <div className="admin-fields">
        <label>Title<input name="title" required minLength={2} maxLength={120} defaultValue={look?.title}/></label>
        <label>Slug<input name="slug" required maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={look?.slug}/></label>
        <label>Display order<input name="display_order" type="number" min={0} max={10000} required defaultValue={look?.display_order??0}/></label>
        <label className="check"><input name="published" type="checkbox" defaultChecked={look?.published}/>Published</label>
      </div>
      <label>Description<textarea name="description" required minLength={5} maxLength={5000} defaultValue={look?.description}/></label>
      <div className="admin-fields">
        <label>Cover image URL<input value={cover} onChange={event=>setCover(event.target.value)} required maxLength={500}/></label>
        <label>Choose a campaign image<select value="" onChange={event=>{if(event.target.value)setCover(event.target.value)}}>
          <option value="">Select an existing cover</option>
          {Object.entries(storefront.data?.banners??{}).map(([key,banner])=><option key={key} value={banner.image}>{banner.eyebrow||key}</option>)}
        </select></label>
        <label>Upload cover image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={async event=>{
          const file=event.target.files?.[0]
          if(!file)return
          setUploading(true);setUploadError('')
          try{setCover(await uploadImage(file))}catch(error){setUploadError(errorText(error))}finally{setUploading(false)}
        }}/></label>
      </div>
      {cover&&/^(\/images\/|\/uploads\/|https:\/\/res\.cloudinary\.com\/)/.test(cover)&&<div className="admin-look-cover"><Photo sizes="320px" src={cover} alt="Lookbook cover preview"/></div>}
      <div className="form-stack">
        <h2>FEATURED PRODUCTS</h2>
        <div className="admin-fields">
          <label>Find catalogue products<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search by product name"/></label>
          <label>Add catalogue product<select value="" disabled={products.length>=24||catalogue.isLoading} onChange={event=>{
            const product=available.find(option=>option.id===Number(event.target.value))
            if(product)setProducts(items=>[...items,product])
          }}><option value="">Select a product</option>{available.map(product=><option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select></label>
        </div>
        <StatusMessage error={catalogue.error}/>
        {products.length?<ul className="admin-look-products">{products.map((product,index)=><li key={product.id}>
          <span>{product.name}{!product.active&&' · Archived'}</span>
          <div className="button-row"><button className="icon" type="button" disabled={index===0} aria-label={'Move '+product.name+' up'} onClick={()=>move(index,-1)}><ArrowUp size={16}/></button>
            <button className="icon" type="button" disabled={index===products.length-1} aria-label={'Move '+product.name+' down'} onClick={()=>move(index,1)}><ArrowDown size={16}/></button>
            <button className="plain-link" type="button" onClick={()=>setProducts(items=>items.filter(item=>item.id!==product.id))}>Remove<span className="sr-only">{' '+product.name}</span></button></div></li>)}</ul>:<p>Select at least one product to save the look.</p>}
      </div>
      <StatusMessage error={error||uploadError}/>
      <button className="btn light" disabled={busy||uploading||!products.length}>{uploading?'UPLOADING COVER':busy?'SAVING':'SAVE LOOKBOOK'}</button>
    </form>
  </>
}

function ExistingLook({identifier}:{identifier:string}){
  const query=useAdmin<AdminLook>('/lookbooks/'+identifier)
  return <Result loading={query.isLoading} error={query.error}>{query.data&&<LookEditor key={identifier} look={query.data}/>}</Result>
}

export function AdminLookbooks({identifier}:{identifier?:string}){
  if(identifier==='new')return <LookEditor key="new"/>
  if(identifier)return <ExistingLook identifier={identifier}/>
  return <LookbookList/>
}

function LookbookList(){
  const query=useAdmin<Look[]>('/lookbooks')
  const {write,error,busy}=useWrite()
  return <>
    <Heading title="Lookbooks"><Link className="btn light" to="/admin/lookbooks/new">CREATE LOOKBOOK <ArrowUpRight size={16}/></Link></Heading>
    <StatusMessage error={error}/>
    <Result loading={query.isLoading} error={query.error}>{query.data?.length?<Table headers={['Look','Status','Display order','Actions']}>
      {query.data.map(look=><tr key={look.id}><td>{look.title}</td><td>{look.published?'Published':'Draft'}</td><td>{look.display_order}</td>
        <td><div className="button-row"><Link className="plain-link" to={'/admin/lookbooks/'+look.id+'/edit'}>Edit<span className="sr-only">{' '+look.title}</span></Link>
          {look.published&&<Link className="plain-link" to={'/lookbook/'+look.slug}>View<span className="sr-only">{' '+look.title}</span></Link>}
          <button className="plain-link" disabled={busy} onClick={()=>{if(confirm('Delete “'+look.title+'”?'))void write('/lookbooks/'+look.id,'DELETE')}}>Delete<span className="sr-only">{' '+look.title}</span></button></div></td>
      </tr>)}</Table>:<p>No lookbooks have been created.</p>}</Result>
  </>
}

type Subscription={id:number;email:string;product:string;size:string;color:string;sku:string;image:string|null;created_at:string;queued_at:string|null;sent_at:string|null;status:'pending'|'queued'|'sent';attempts:number;delivery_method:string|null}
type Subscriptions={smtp_configured:boolean;has_more:boolean;items:Subscription[]}
const statusText={pending:'Waiting for stock',queued:'Queued for delivery',sent:'Sent'}
const timestamp=(iso:string)=>new Date(iso.endsWith('Z')?iso:iso+'Z').toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})

export function AdminRestocks(){
  const [search,setSearch]=useState(''),[product,setProduct]=useState(''),[size,setSize]=useState(''),[status,setStatus]=useState(''),[offset,setOffset]=useState(0)
  const q=useDebounced(search)
  const catalogue=useAdmin<ProductOption[]>('/products')
  const metadata=useAdmin<Metadata>('/metadata')
  const params=new URLSearchParams({offset:String(offset)})
  if(q.trim())params.set('q',q.trim())
  if(product)params.set('product_id',product)
  if(size)params.set('size_id',size)
  if(status)params.set('status',status)
  const query=useAdmin<Subscriptions>('/restock-subscriptions?'+params)
  const {write,error,busy}=useWrite()
  return <>
    <Heading title="Back-in-stock notifications"/>
    <div className="admin-filters">
      <label>Search subscriptions<input type="search" value={search} onChange={event=>{setSearch(event.target.value);setOffset(0)}} placeholder="Email, product, or SKU"/></label>
      <label>Product<select value={product} onChange={event=>{setProduct(event.target.value);setOffset(0)}}><option value="">All products</option>{catalogue.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Size<select value={size} onChange={event=>{setSize(event.target.value);setOffset(0)}}><option value="">All sizes</option>{metadata.data?.sizes.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Notification status<select value={status} onChange={event=>{setStatus(event.target.value);setOffset(0)}}><option value="">All statuses</option>{Object.entries(statusText).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    <StatusMessage error={error||catalogue.error||metadata.error}/>
    <Result loading={query.isLoading} error={query.error}>
      {query.data?.smtp_configured===false&&<p>SMTP is unavailable. Restocked subscriptions stay queued until email delivery is configured or an admin records a manual notification.</p>}
      {query.data?.items.length?<Table headers={['Subscriber','Product','Variant','Subscribed','Status','Action']}>{query.data.items.map(item=>
        <tr key={item.id}>
          <td>{item.email}</td><td><div className="restock-product">{item.image&&<Photo sizes="44px" src={item.image}/>}<span>{item.product}</span></div></td>
          <td>{item.size} / {item.color}<br/>{item.sku}</td>
          <td>{timestamp(item.created_at)}</td>
          <td>{statusText[item.status]}{item.sent_at&&<><br/>{timestamp(item.sent_at)} · {item.delivery_method==='smtp'?'Email':'Manual'}</>}
            {item.status==='queued'&&item.attempts>0&&<><br/>{item.attempts} failed {item.attempts===1?'attempt':'attempts'}</>}</td>
          <td>{item.status==='queued'&&<button className="plain-link" disabled={busy} onClick={()=>{if(confirm('Record that this subscriber has already been notified?'))void write('/restock-subscriptions/'+item.id+'/mark-sent','POST')}}>Mark as sent</button>}</td>
        </tr>)}</Table>:<p>No subscriptions match these filters.</p>}
      {(offset>0||query.data?.has_more)&&<div className="button-row">
        <button className="btn outline" disabled={offset===0} onClick={()=>setOffset(offset-50)}>PREVIOUS</button>
        <button className="btn outline" disabled={!query.data?.has_more} onClick={()=>setOffset(offset+50)}>NEXT</button>
      </div>}
    </Result>
  </>
}

