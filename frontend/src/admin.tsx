import { useState, type ReactNode } from 'react'
import { Link, Navigate, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Boxes, ClipboardList, Image, LayoutDashboard, Package, Settings, Users } from 'lucide-react'
import { api, errorText, inr, logout, type Metadata, type Order, type Product, statuses, useShop, useUser } from './data'
import { AuthPage } from './account'
import { OrderReceipt } from './checkout'
import { useStorefront } from './home'
import { SUPPORT } from './support-content'
import { Brand, Loading, Meta, Overlay, Photo, StatusMessage } from './ui'
import { MetricValue } from './motion-system'
import { Heading, Result, Table, uploadImage, useAdmin, useWrite } from './admin-ui'
import { AdminLookbooks, AdminRestocks } from './admin-features'

const menu=[['Overview','',LayoutDashboard],['Products','products',Package],['Categories','categories',Boxes],['Collections','collections',Boxes],['Sizes','sizes',Boxes],['Colours','colors',Boxes],['Inventory','inventory',Package],['Back-in-stock','restock-subscriptions',Package],['Orders','orders',ClipboardList],['Customers','customers',Users],['Coupons','coupons',ClipboardList],['Reviews','reviews',ClipboardList],['Campaigns','banners',Image],['Lookbooks','lookbooks',Image],['Website content','content',Image],['Analytics','analytics',LayoutDashboard],['Settings','settings',Settings]] as const
const label=(value:string)=>value.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())
type Metrics={revenue:number;orders:number;customers:number;products:number;aov:number;pending:number;low_stock:number;new_customers:number;daily:{date:string;value:number}[];best:{name:string;quantity:number}[];recent:Order[]}
function Overview({analytics=false}:{analytics?:boolean}){
  const [start,setStart]=useState(''),[end,setEnd]=useState('')
  const params=new URLSearchParams()
  if(start)params.set('start',start+'T00:00:00')
  if(end)params.set('end',end+'T23:59:59')
  const query=useAdmin<Metrics>('/metrics?'+params),data=query.data
  const max=Math.max(1,...(data?.daily.map(d=>Number(d.value))??[]))
  return <><Heading title={analytics?'Sales analytics':'Overview'}/><div className="admin-filters"><label>From<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Through<input type="date" value={end} min={start||undefined} onChange={e=>setEnd(e.target.value)}/></label></div>
    <Result loading={query.isLoading} error={query.error}>{data&&<><div className="metric-grid">{([['Collected revenue',data.revenue,true],['Orders',data.orders],['Customers',data.customers],['Active products',data.products],['Average paid order',data.aov,true],['Pending orders',data.pending],['Low stock variants',data.low_stock],['New customers in period',data.new_customers]] as const).map(([label,value,currency])=><div className="panel" key={label}><p>{label}</p><strong><MetricValue value={Number(value)} currency={currency}/></strong></div>)}</div>
    <div className="admin-columns"><section className="panel"><h2>COLLECTED REVENUE</h2>{data.daily.length?<div className="chart">{data.daily.map(point=><div key={point.date}><span>{point.date}</span><div><i style={{width:(Number(point.value)*100/max)+'%'}}/></div><b>{inr(point.value)}</b></div>)}</div>:<p>No paid orders in this date range.</p>}</section><section className="panel"><h2>BEST-SELLING PRODUCTS</h2>{data.best.length?<Table headers={['Product','Units']} >{data.best.map(item=><tr key={item.name}><td>{item.name}</td><td>{item.quantity}</td></tr>)}</Table>:<p>No sales in this date range.</p>}</section></div>
    <section className="panel"><h2>RECENT ORDERS</h2>{data.recent.length?<Table headers={['Reference','Status','Total']}>{data.recent.map(order=><tr key={order.reference}><td><Link to={'/admin/orders?q='+order.reference}>{order.reference}</Link></td><td>{statuses[order.status]}</td><td>{inr(order.total)}</td></tr>)}</Table>:<p>No orders in this date range.</p>}</section></>}</Result>
  </>
}
type Entry=Record<string,string|number|boolean|null>
type EditableField={name:string;type?:'text'|'textarea'|'number'|'checkbox'|'datetime-local'|'image';choices?:string[];initial?:string|number|boolean;required?:boolean}
const collectionFields:EditableField[]=[{name:'name',required:true},{name:'slug',required:true},{name:'description',type:'textarea'},{name:'image',type:'image',initial:'/images/fallback.webp',required:true}]
const resourceFields:Record<string,EditableField[]>={
  categories:collectionFields,collections:collectionFields,
  sizes:[{name:'name',required:true}],
  colors:[{name:'name',required:true},{name:'hex',initial:'#242424',required:true}],
  coupons:[{name:'code',required:true},{name:'kind',choices:['percent','fixed']},{name:'value',type:'number',required:true},{name:'minimum',type:'number',initial:0},{name:'usage_limit',type:'number',initial:0},{name:'expires_at',type:'datetime-local'},{name:'active',type:'checkbox',initial:true}],
  banners:[{name:'placement',choices:['hero','editorial','featured']},{name:'eyebrow'},{name:'title',required:true},{name:'subtitle'},{name:'image',type:'image',required:true},{name:'link',initial:'/shop',required:true},{name:'active',type:'checkbox',initial:true}]
}
function EditFields({fields,values,update,onError,onUpload}:{fields:EditableField[];values:Entry;update:(key:string,v:string|number|boolean|null)=>void;onError:(error:string)=>void;onUpload:(busy:boolean)=>void}){
  return <div className="admin-fields">{fields.map(({name,type,choices,required})=>{
    const value=values[name]
    const text=String(value??'')
    if(type==='checkbox')return <label key={name} className="check"><input type="checkbox" checked={!!value} onChange={e=>update(name,e.target.checked)}/>{label(name)}</label>
    return <label key={name}>{label(name)}{choices?<select value={text} onChange={e=>update(name,e.target.value)}>{choices.map(choice=><option key={choice}>{choice}</option>)}</select>:type==='textarea'?<textarea value={text} required={required} onChange={e=>update(name,e.target.value)}/>:<input value={type==='datetime-local'?text.slice(0,16):text} type={type==='image'?'text':type??'text'} step={type==='number'?'any':undefined} required={required} onChange={e=>update(name,type==='number'&&e.target.value!==''?Number(e.target.value):e.target.value)}/>}
    {type==='image'&&<input type="file" accept="image/jpeg,image/png,image/webp" aria-label={'Upload '+label(name)} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;onUpload(true);try{update(name,await uploadImage(file))}catch(error){onError(errorText(error))}finally{onUpload(false)}}}/>}</label>
  })}</div>
}
function Resource({resource}:{resource:string}){
  const path='/resources/'+resource,query=useAdmin<Entry[]>(path),fields=resourceFields[resource]
  const [entry,setEntry]=useState<Entry|null>(null),[uploading,setUploading]=useState(false),[uploadError,setUploadError]=useState('')
  const {write,error,busy}=useWrite()
  const title=resource==='banners'?'Campaigns':resource==='colors'?'Colours':label(resource)
  const columns=resource==='coupons'?['code','kind','value','active']:resource==='banners'?['placement','title','active']:resource==='sizes'?['name']:resource==='colors'?['name','hex']:['name','slug']
  return <><Heading title={title}><button className="btn light" onClick={()=>{setUploadError('');setEntry(Object.fromEntries(fields.map(field=>[field.name,field.initial??field.choices?.[0]??''])))}}>ADD {resource==='categories'?'CATEGORY':resource==='banners'?'CAMPAIGN':resource.slice(0,-1).toUpperCase()}</button></Heading>
    <StatusMessage error={error}/>
    <Result loading={query.isLoading} error={query.error}><Table headers={[...columns.map(label),'Actions']}>{query.data?.map(item=><tr key={String(item.id)}>{columns.map(key=><td key={key}>{typeof item[key]==='boolean'?item[key]?'Yes':'No':item[key]}</td>)}<td><button className="plain-link" onClick={()=>{setUploadError('');setEntry(item)}}>Edit</button> <button className="plain-link" disabled={busy} onClick={()=>{if(confirm('Remove this '+title.toLowerCase().replace(/s$/,'')+' entry?'))void write(path+'/'+item.id,'DELETE')}}>Remove</button></td></tr>)}</Table></Result>
    <Overlay open={!!entry} close={()=>setEntry(null)} title={entry?.id?'EDIT ENTRY':'NEW ENTRY'}>{entry&&<form className="form-stack" onSubmit={async e=>{e.preventDefault();const payload={...entry, ...(resource==='coupons'?{expires_at:entry.expires_at||null}:{})};if(await write(path+(entry.id?'/'+entry.id:''),entry.id?'PUT':'POST',payload))setEntry(null)}}>
      <EditFields fields={fields} values={entry} update={(key,v)=>setEntry(previous=>({...previous,[key]:v}))} onError={setUploadError} onUpload={setUploading}/><StatusMessage error={error||uploadError}/><button className="btn light" disabled={busy||uploading}>SAVE</button>
    </form>}</Overlay>
  </>
}
function Products(){
  const [search,setSearch]=useState('')
  const query=useAdmin<Entry[]>('/products?q='+encodeURIComponent(search)),{write,error,busy}=useWrite()
  return <><Heading title="Products"><Link to="/admin/products/new" className="btn light">ADD PRODUCT <ArrowUpRight size={16}/></Link></Heading><input className="admin-search" aria-label="Find products" placeholder="Search products" value={search} onChange={e=>setSearch(e.target.value)}/><StatusMessage error={error}/>
  <Result loading={query.isLoading} error={query.error}><Table headers={['Product','SKU','Audience','Price','Status','Actions']}>{query.data?.map(p=><tr key={String(p.id)}><td><Link to={'/admin/products/'+p.id+'/edit'}>{p.name}</Link></td><td>{p.sku}</td><td>{p.audience}</td><td>{inr(Number(p.sale_price??p.price))}</td><td>{p.active?'Published':'Archived'}</td><td><Link className="plain-link" to={'/admin/products/'+p.id+'/edit'}>Edit</Link> {p.active&&<button className="plain-link" disabled={busy} onClick={()=>{if(confirm('Archive this product?'))void write('/products/'+p.id,'DELETE')}}>Archive</button>}</td></tr>)}</Table></Result></>
}
const productFields:EditableField[]=[{name:'name',required:true},{name:'sku',required:true},{name:'slug',required:true},{name:'audience',choices:['men','women','unisex'],initial:'unisex'},{name:'price',type:'number',required:true},{name:'sale_price',type:'number'},{name:'description',type:'textarea',required:true},{name:'material'},{name:'care'},{name:'weight',type:'number',initial:0},{name:'tags'},{name:'seo_title'},{name:'seo_description',type:'textarea'},{name:'featured',type:'checkbox',initial:false},{name:'bestseller',type:'checkbox',initial:false},{name:'is_new',type:'checkbox',initial:true},{name:'active',type:'checkbox',initial:true}]
type EditVariant={sku:string;size_id:number;color_id:number;stock:number}
function ProductForm({data,meta}:{data?:Product;meta:Metadata}){
  const navigate=useNavigate(),{write,error,busy}=useWrite()
  const [values,setValues]=useState<Entry>(()=>Object.fromEntries(productFields.map(field=>[field.name,field.name==='tags'?data?.tags.join(', ')??'':(data?.[field.name as keyof Product] as string|number|boolean|null|undefined)??field.initial??''])))
  const [category,setCategory]=useState(data?.category_id??meta.categories[0]?.id??0),[collection,setCollection]=useState(data?.collection_id??meta.collections[0]?.id??0)
  const [images,setImages]=useState(data?.images.map(img=>img.url)??[]),[variants,setVariants]=useState<EditVariant[]>(data?.variants??[])
  const [uploadError,setUploadError]=useState(''),[uploading,setUploading]=useState(false)
  return <><Heading title={data?'Edit product':'Add product'}/><form className="panel form-stack" onSubmit={async e=>{
    e.preventDefault();const result=await write<{id:number}>('/products'+(data?'/'+data.id:''),data?'PUT':'POST',{...values,category_id:category,collection_id:collection,sale_price:values.sale_price===''?null:values.sale_price,tags:String(values.tags).split(',').map(tag=>tag.trim()).filter(Boolean),images,variants})
    if(result)navigate('/admin/products')
  }}><EditFields fields={productFields} values={values} update={(key,value)=>setValues(previous=>({...previous,[key]:value}))} onError={setUploadError} onUpload={setUploading}/>
  <div className="admin-fields"><label>Category<select value={category} onChange={e=>setCategory(Number(e.target.value))}>{meta.categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Collection<select value={collection} onChange={e=>setCollection(Number(e.target.value))}>{meta.collections.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
  <div><h2>IMAGES</h2><label>Upload product images<input aria-label="Upload product images" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={async e=>{
    const selected=Array.from(e.target.files??[]);setUploading(true);setUploadError('')
    try{const urls=await Promise.all(selected.map(uploadImage));setImages(previous=>[...previous,...urls].slice(0,12))}
    catch(error){setUploadError(errorText(error))}
    finally{setUploading(false)}
  }}/></label>{uploading&&<p>Uploading images…</p>}<div className="admin-images">{images.map((url,index)=><div key={index}><Photo src={url}/><button className="plain-link" type="button" onClick={()=>setImages(images.filter((_,i)=>i!==index))}>Remove</button></div>)}</div></div>
  <div><h2>VARIANTS</h2>{variants.map((variant,i)=><div className="variant-editor" key={i}>
    <label>SKU<input required value={variant.sku} onChange={e=>setVariants(variants.map((v,index)=>index===i?{...v,sku:e.target.value}:v))}/></label>
    {(['size_id','color_id'] as const).map(key=><label key={key}>{key==='size_id'?'Size':'Colour'}<select value={variant[key]} onChange={e=>setVariants(variants.map((v,index)=>index===i?{...v,[key]:Number(e.target.value)}:v))}>{(key==='size_id'?meta.sizes:meta.colors).map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>)}
    <label>Stock<input required min={0} type="number" value={variant.stock} onChange={e=>setVariants(variants.map((v,index)=>index===i?{...v,stock:Number(e.target.value)}:v))}/></label><button type="button" className="plain-link" onClick={()=>setVariants(variants.filter((_,index)=>index!==i))}>Remove</button></div>)}
    <button type="button" className="btn outline" onClick={()=>setVariants([...variants,{sku:'',size_id:meta.sizes[0]?.id??0,color_id:meta.colors[0]?.id??0,stock:0}])}>ADD VARIANT</button></div>
  <StatusMessage error={error||uploadError}/><button className="btn light" disabled={busy||uploading}>SAVE PRODUCT</button></form></>
}
function EditProduct({identifier}:{identifier?:string}){
  const query=useAdmin<Product>('/products/'+identifier,!!identifier),meta=useAdmin<Metadata>('/metadata')
  return <Result loading={query.isLoading||meta.isLoading} error={query.error??meta.error}>{meta.data&&(!identifier||query.data)&&<ProductForm key={identifier??'new'} data={query.data} meta={meta.data}/>}</Result>
}
type InventoryRow={variant_id:number;sku:string;product:string;stock:number}
function InventoryPage(){
  const query=useAdmin<InventoryRow[]>('/inventory'),[row,setRow]=useState<InventoryRow|null>(null)
  const history=useAdmin<{delta:number;reason:string;created_at:string}[]>('/inventory/'+row?.variant_id+'/history',!!row)
  const {write,error,busy}=useWrite()
  return <><Heading title="Inventory"/><Result loading={query.isLoading} error={query.error}><Table headers={['Product','SKU','Stock','Action']}>{query.data?.map(v=><tr key={v.variant_id}><td>{v.product}</td><td>{v.sku}</td><td className={v.stock<5?'accent':''}>{v.stock}{v.stock<5?' · Low stock':''}</td><td><button className="plain-link" onClick={()=>setRow(v)}>Adjust / History</button></td></tr>)}</Table></Result>
    <Overlay open={!!row} close={()=>setRow(null)} title={row?.sku??'Stock'}>{row&&<><form className="form-stack" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);if(await write('/inventory/'+row.variant_id,'PATCH',{delta:Number(data.get('delta')),reason:data.get('reason')}))form.reset()}}>
      <label>Stock change<input type="number" name="delta" required placeholder="Use a negative number to remove units"/></label><label>Reason<input name="reason" required minLength={3} maxLength={120}/></label><StatusMessage error={error}/><button className="btn light" disabled={busy}>APPLY ADJUSTMENT</button></form><h3>ADJUSTMENT HISTORY</h3><Result loading={history.isLoading} error={history.error}><Table headers={['Units','Reason','UTC date']}>{history.data?.map((event,i)=><tr key={i}><td>{event.delta}</td><td>{event.reason}</td><td>{event.created_at.slice(0,10)}</td></tr>)}</Table></Result></>}</Overlay>
  </>
}
function OrderAdmin(){
  const [params]=useSearchParams(),[q,setQuery]=useState(params.get('q')??''),[status,setStatus]=useState(''),[selected,setSelected]=useState('')
  const storefront=useStorefront()
  const query=useAdmin<Order[]>('/orders?'+new URLSearchParams({q,status})),{write,busy,error}=useWrite()
  const order=query.data?.find(o=>o.reference===selected)
  const actions:Record<string,string[]>={confirmed:['processing','cancelled','refunded'],processing:['shipped','cancelled','refunded'],shipped:['delivered'],delivered:['refunded'],payment_review:['refunded']}
  return <><Heading title="Orders">{storefront.data?.online_payment&&<button className="btn outline" disabled={busy} onClick={()=>void write('/orders/reconcile','POST')}>RECONCILE ONLINE ORDERS</button>}</Heading><div className="admin-filters"><input aria-label="Search orders" value={q} onChange={e=>setQuery(e.target.value)} placeholder="Reference or email"/><select aria-label="Order status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{['awaiting_payment','confirmed','processing','shipped','delivered','cancelled','expired','payment_review','refunded'].map(key=><option value={key} key={key}>{statuses[key]}</option>)}</select></div><StatusMessage error={error}/>
  <Result loading={query.isLoading} error={query.error}><Table headers={['Order','Customer','Status','Total']}>{query.data?.map(o=><tr key={o.reference}><td><button className="plain-link" onClick={()=>setSelected(o.reference)}>{o.reference}</button></td><td>{o.email}</td><td>{statuses[o.status]}</td><td>{inr(o.total)}</td></tr>)}</Table></Result>
  <Overlay open={!!order} close={()=>setSelected('')} title="ORDER DETAILS">{order&&<><div className="print-receipt"><h2>The Devil Store order invoice</h2><OrderReceipt order={order}/></div><StatusMessage error={error}/><div className="button-row"><button className="btn outline" onClick={()=>window.print()}>PRINT INVOICE</button>{actions[order.status]?.filter(status=>status==='refunded'?order.payment.method==='razorpay':status==='cancelled'?order.payment.status!=='paid':true).map(status=><button className="btn outline" key={status} disabled={busy} onClick={()=>{if(!['cancelled','refunded'].includes(status)||confirm('Apply '+status+' to this order?'))void write('/orders/'+order.reference,'PATCH',{status})}}>{status==='refunded'?order.payment.status==='refund_pending'?'CHECK REFUND':'REFUND':statuses[status].toUpperCase()}</button>)}</div></>}</Overlay></>
}
type Customer={id:number;email:string;name:string;active:boolean;created_at:string}
function Customers(){
  const query=useAdmin<Customer[]>('/customers'),[selected,setSelected]=useState<Customer|null>(null)
  const orders=useAdmin<Order[]>('/customers/'+selected?.id+'/orders',!!selected),{write,error,busy}=useWrite()
  return <><Heading title="Customers"/><StatusMessage error={error}/><Result loading={query.isLoading} error={query.error}><Table headers={['Customer','Email','Status','Action']}>{query.data?.map(item=><tr key={item.id}><td><button className="plain-link" onClick={()=>setSelected(item)}>{item.name}</button></td><td>{item.email}</td><td>{item.active?'Active':'Disabled'}</td><td><button className="plain-link" disabled={busy} onClick={()=>void write('/customers/'+item.id,'PATCH',{active:!item.active})}>{item.active?'Disable':'Enable'}</button></td></tr>)}</Table></Result>
  <Overlay open={!!selected} close={()=>setSelected(null)} title={selected?.name??'Customer'}>{selected&&<p>{selected.email} · Joined {selected.created_at.slice(0,10)}</p>}<Result loading={orders.isLoading} error={orders.error}>{orders.data?.length?<Table headers={['Order','Status','Total']}>{orders.data.map(o=><tr key={o.reference}><td><Link to={'/admin/orders?q='+o.reference}>{o.reference}</Link></td><td>{statuses[o.status]}</td><td>{inr(o.total)}</td></tr>)}</Table>:<p>No orders for this customer.</p>}</Result></Overlay></>
}
type Moderation={id:number;product:string;customer:string;body:string;rating:number;approved:boolean}
function Reviews(){
  const query=useAdmin<Moderation[]>('/reviews'),{write,error,busy}=useWrite()
  return <><Heading title="Review moderation"/><StatusMessage error={error}/><Result loading={query.isLoading} error={query.error}><Table headers={['Product','Customer','Review','Status','Action']}>{query.data?.map(item=><tr key={item.id}><td>{item.product}</td><td>{item.customer}</td><td><b>{item.rating}/5</b> · {item.body}</td><td>{item.approved?'Published':'In moderation'}</td><td><button className="plain-link" disabled={busy} onClick={()=>void write('/reviews/'+item.id,'PATCH',{active:!item.approved})}>{item.approved?'Unpublish':'Approve'}</button></td></tr>)}</Table></Result></>
}
type Store={name:string;email:string;free_shipping:number;shipping:number;express:number;tax_percent:number;cod:boolean;announcements:string[];social:Record<string,string>;country:string}
function SettingsForm({store}:{store:Store}){
  const {write,error,busy}=useWrite()
  return <form className="panel form-stack" onSubmit={async e=>{
    e.preventDefault();const d=new FormData(e.currentTarget)
    const social=Object.fromEntries(String(d.get('social')).split('\n').filter(line=>line.includes('=')).map(line=>[line.split('=')[0].trim(),line.slice(line.indexOf('=')+1).trim()]))
    await write('/settings','PUT',{name:d.get('name'),email:d.get('email'),country:'India',free_shipping:Number(d.get('free_shipping')),shipping:Number(d.get('shipping')),express:Number(d.get('express')),tax_percent:Number(d.get('tax_percent')),cod:d.has('cod'),announcements:String(d.get('announcements')).split('\n').map(line=>line.trim()).filter(Boolean),social})
  }}><div className="admin-fields">{(['name','email','free_shipping','shipping','express','tax_percent'] as const).map(key=><label key={key}>{label(key)}<input required defaultValue={store[key]} name={key} type={key==='name'?'text':key==='email'?'email':'number'} min={0} step="0.01"/></label>)}</div><label className="check"><input defaultChecked={store.cod} name="cod" type="checkbox"/>Enable cash on delivery</label><label>Announcement messages, one per line<textarea name="announcements" defaultValue={store.announcements.join('\n')}/></label><label>Social links, one Name=https://… entry per line<textarea name="social" defaultValue={Object.entries(store.social).map(([name,url])=>name+'='+url).join('\n')}/></label><StatusMessage error={error}/><button className="btn light" disabled={busy}>SAVE SETTINGS</button></form>
}
function StoreSettings(){
  const query=useAdmin<Store>('/settings')
  return <><Heading title="Store settings"/><Result loading={query.isLoading} error={query.error}>{query.data&&<SettingsForm store={query.data}/>}</Result></>
}
function Content(){
  const pages=useAdmin<Record<string,{title:string;body:string}>>('/content')
  const messages=useAdmin<{name:string;email:string;message:string}[]>('/messages')
  const subs=useAdmin<{email:string;created_at:string}[]>('/subscribers')
  const {write,error,busy}=useWrite(),[page,setPage]=useState('about')
  const current=pages.data?.[page]??SUPPORT[page]
  return <><Heading title="Website content"/><StatusMessage error={error??pages.error}/><form className="panel form-stack" onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);await write('/content/'+page,'PUT',{title:data.get('title'),body:data.get('body')})}}>
    <label>Page<select value={page} onChange={e=>setPage(e.target.value)}>{Object.keys(SUPPORT).map(key=><option value={key} key={key}>{label(key.replaceAll('-',' '))}</option>)}</select></label><label key={page+'title'}>Title<input name="title" defaultValue={current.title} minLength={2} maxLength={120} required/></label><label key={page+'body'}>Body<textarea rows={8} name="body" defaultValue={current.body} minLength={10} maxLength={16000} required/></label><button className="btn light" disabled={busy}>PUBLISH PAGE</button>
  </form><div className="admin-columns"><div className="panel"><h2>NEWSLETTER SUBSCRIBERS</h2><Result loading={subs.isLoading} error={subs.error}><Table headers={['Email','Subscribed (UTC)']}>{subs.data?.map(item=><tr key={item.email}><td>{item.email}</td><td>{item.created_at.slice(0,10)}</td></tr>)}</Table></Result></div><div className="panel"><h2>CONTACT MESSAGES</h2><Result loading={messages.isLoading} error={messages.error}><Table headers={['From','Message']}>{messages.data?.map((item,i)=><tr key={i}><td>{item.name}<br/>{item.email}</td><td>{item.message}</td></tr>)}</Table></Result></div></div></>
}
export default function Admin(){
  const {section='',id,action}=useParams(),{user,ready}=useUser(),navigate=useNavigate()
  const [error,setError]=useState('')
  if(section==='login')return <AuthPage key="admin" mode="admin-login"/>
  if(!ready)return <div className="shell section"><Loading/></div>
  if(user?.role!=='admin')return <Navigate replace to="/admin/login"/>
  const screens:Record<string,ReactNode>={'':<Overview/>,analytics:<Overview key="analytics" analytics/>,products:id==='new'?<EditProduct/>:id&&action==='edit'?<EditProduct identifier={id}/>:<Products/>,inventory:<InventoryPage/>,lookbooks:<AdminLookbooks identifier={id}/>,"restock-subscriptions":<AdminRestocks/>,orders:<OrderAdmin/>,customers:<Customers/>,reviews:<Reviews/>,settings:<StoreSettings/>,content:<Content/>}
  return <div className="admin"><Meta title="Store administration"/><aside><Brand/><p className="eyebrow">STORE ADMIN</p><nav aria-label="Administration">{menu.map(([label,key,Icon])=><NavLink end={key===''} key={key} to={'/admin'+(key?'/'+key:'')}><Icon size={17}/>{label}</NavLink>)}</nav><Link to="/" className="plain-link">View storefront <ArrowUpRight size={14}/></Link><button className="plain-link" onClick={async()=>{try{await logout();navigate('/admin/login')}catch(e){setError(errorText(e))}}}>Sign out</button><StatusMessage error={error}/></aside><main>{resourceFields[section]?<Resource key={section} resource={section}/>:screens[section]??<Heading title="Section not found"/>}</main></div>
}

