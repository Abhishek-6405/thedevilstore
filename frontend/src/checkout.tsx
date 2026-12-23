import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { useForm, type UseFormRegisterReturn, type FieldErrors } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, LoaderCircle, ShoppingBag } from 'lucide-react'
import { afterBagSync, api, errorText, inr, itemsForApi, price, type Address, type BagItem, type Order, type Totals, useShop, useUser, statuses } from './data'
import { BagLines } from './layout'
import { useStorefront } from './home'
import { Empty, Meta, Photo, StatusMessage } from './ui'
import { ValueFeedback } from './motion-system'

const addressSchema=z.object({
  name:z.string().trim().min(2,'Enter the full name.').max(120),
  phone:z.string().regex(/^(?:\+91)?[6-9][0-9]{9}$/,'Enter a valid Indian mobile number.'),
  line1:z.string().trim().min(4,'Enter the street address.').max(180),
  line2:z.string().max(180),
  city:z.string().trim().min(2,'Enter a city.').max(100),
  state:z.string().min(2,'Choose a state or territory.').max(100),
  pin:z.string().regex(/^[1-9][0-9]{5}$/,'Enter a six-digit Indian PIN code.'),
  gst:z.string().regex(/^(?:[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/,'Enter a valid GSTIN or leave it empty.')
})
const schema=addressSchema.extend({email:z.email('Enter a valid email address.').max(254)})
type CheckoutFields=z.infer<typeof schema>
type AddressFields=z.infer<typeof addressSchema>
export const emptyAddress:Address={name:'',phone:'',line1:'',line2:'',city:'',state:'',pin:'',gst:''}
const states=['Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh','Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal']
const fields:[keyof AddressFields,string,string?][]=[['name','Full name','name'],['phone','Mobile number','tel'],['line1','Street address','address-line1'],['line2','Apartment, suite or landmark (optional)','address-line2'],['city','City','address-level2'],['state','State or union territory','address-level1'],['pin','PIN code','postal-code'],['gst','GSTIN (optional)']]
export function AddressInputs({register,errors}:{register:(key:keyof AddressFields)=>UseFormRegisterReturn;errors:FieldErrors<CheckoutFields>}){
  return <div className="address-fields">{fields.map(([key,label,auto])=><label key={key}>{label}{key==='state'?<select {...register(key)}><option value="">Choose a state</option>{states.map(state=><option key={state}>{state}</option>)}</select>:<input {...register(key)} autoComplete={auto} inputMode={key==='pin'?'numeric':key==='phone'?'tel':undefined} maxLength={key==='pin'?6:key==='gst'?15:undefined}/>}<small className="field-error">{errors[key]?.message}</small></label>)}</div>
}
export function AddressEditor({initial,save,cancel}:{initial?:Address;save:(address:Address)=>Promise<void>;cancel:()=>void}){
  const [error,setError]=useState('')
  const {register,handleSubmit,formState:{errors,isSubmitting}}=useForm<AddressFields>({resolver:zodResolver(addressSchema),defaultValues:initial??emptyAddress})
  return <form className="form-stack" noValidate onSubmit={handleSubmit(async data=>{try{await save(data)}catch(e){setError(errorText(e))}})}><AddressInputs register={register} errors={errors}/><StatusMessage error={error}/><div className="button-row"><button className="btn light" disabled={isSubmitting}>SAVE ADDRESS</button><button className="btn outline" type="button" onClick={cancel}>CANCEL</button></div></form>
}

function useQuote(bag:BagItem[],coupon:string,delivery='standard'){
  return useQuery({queryKey:['quote',itemsForApi(bag),coupon,delivery],queryFn:()=>api<Totals>('/checkout/quote','POST',{items:itemsForApi(bag),coupon,delivery}),enabled:bag.length>0,retry:false})
}
function TotalsView({totals}:{totals:Totals}){
  return <dl className="totals"><div><dt>Subtotal</dt><dd><ValueFeedback>{inr(totals.subtotal)}</ValueFeedback></dd></div><div><dt>Discount</dt><dd><ValueFeedback>{'−'+inr(totals.discount)}</ValueFeedback></dd></div><div><dt>Shipping</dt><dd><ValueFeedback>{Number(totals.shipping)===0?'Free':inr(totals.shipping)}</ValueFeedback></dd></div><div><dt>Taxes</dt><dd><ValueFeedback>{inr(totals.tax)}</ValueFeedback></dd></div><div className="grand-total"><dt>Total</dt><dd><ValueFeedback>{inr(totals.total)}</ValueFeedback></dd></div></dl>
}
const bagSubtotal=(bag:BagItem[])=>bag.reduce((sum,item)=>sum+price(item.product)*item.quantity,0)
function CouponForm(){
  const current=useShop(s=>s.coupon),bag=useShop(s=>s.bag)
  const [entry,setEntry]=useState(current),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  return <form className="coupon-form" onSubmit={async e=>{
    e.preventDefault();setError('');setBusy(true)
    try{const coupon=entry.trim().toUpperCase();await api('/checkout/quote','POST',{items:itemsForApi(bag),coupon});useShop.setState({coupon});setEntry(coupon)}
    catch(e){setError(errorText(e))}
    finally{setBusy(false)}
  }}><label htmlFor="coupon-entry">PROMO CODE</label><div><input id="coupon-entry" placeholder="Enter code" value={entry} onChange={e=>setEntry(e.target.value)} maxLength={40}/><button className="btn outline" disabled={busy} aria-busy={busy}>APPLY</button></div>
  {current&&<button className="plain-link feedback-enter" key={current} type="button" onClick={()=>{useShop.setState({coupon:''});setEntry('');setError('')}}>Remove {current}</button>}<StatusMessage error={error}/></form>
}
export function Cart(){
  const bag=useShop(s=>s.bag),coupon=useShop(s=>s.coupon)
  const {data}=useStorefront(),quote=useQuote(bag,coupon)
  const threshold=data?.store.free_shipping??1999,subtotal=bagSubtotal(bag)
  return <><Meta title="Your bag"/><div className="page-hero"><div className="shell"><div className="eyebrow">THE DEVIL STORE</div><h1>YOUR BAG</h1></div></div><section className="shell section">{bag.length?<div className="two-col"><div><div className="shipping-progress"><p>{subtotal>=threshold?'Your bag qualifies for free standard shipping.':'You’re '+inr(threshold-subtotal)+' away from free standard shipping.'}</p><progress aria-label="Progress toward free shipping" value={Math.min(subtotal,threshold||1)} max={threshold||1}/></div><BagLines/><Link className="text-link" to="/shop"><ArrowLeft size={16}/> CONTINUE SHOPPING</Link></div><div className="panel order-summary"><h2>ORDER SUMMARY</h2><CouponForm/>{quote.data&&<TotalsView totals={quote.data}/>}<StatusMessage error={quote.error}/><Link className="btn red" to="/checkout">CHECKOUT <ArrowUpRight size={17}/></Link></div></div>:<Empty title="YOUR BAG IS EMPTY" body="Build your uniform from the latest drop."/ >}</section></>
}
type Proof={razorpay_order_id:string;razorpay_payment_id:string;razorpay_signature:string}
type RazorpayOptions={key:string;order_id:string;amount:number;currency:string;name:string;description:string;prefill:{name:string;email:string;contact:string};handler:(proof:Proof)=>void;modal:{ondismiss:()=>void}}
declare global { interface Window {Razorpay?:new(options:RazorpayOptions)=>{open:()=>void;on:(name:string,callback:()=>void)=>void}}}
let razorpayLoad:Promise<void>|undefined
function razorpayScript(){
  if(window.Razorpay)return Promise.resolve()
  if(!razorpayLoad)razorpayLoad=new Promise<void>((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='https://checkout.razorpay.com/v1/checkout.js';script.async=true
    script.onload=()=>resolve()
    script.onerror=()=>{script.remove();razorpayLoad=undefined;reject(new Error('Razorpay could not load. Please try again.'))}
    document.head.append(script)
  })
  return razorpayLoad
}
const steps=['Contact','Shipping address','Delivery','Payment','Review']
type Created={order:Order;razorpay:null|{key:string;order_id:string;amount:number}}
const checkoutAttemptStorage='devil-checkout-attempt'

async function checkoutRequestKey(payload:object){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))
  const fingerprint=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('')
  try{
    const previous=JSON.parse(sessionStorage.getItem(checkoutAttemptStorage)??'null')
    if(previous?.fingerprint===fingerprint&&typeof previous.key==='string')return previous.key as string
  }catch{/* A damaged local entry can be replaced. */}
  const key=crypto.randomUUID()
  sessionStorage.setItem(checkoutAttemptStorage,JSON.stringify({fingerprint,key}))
  return key
}

export function CheckoutPage(){
  const user=useUser(s=>s.user)
  const bag=useShop(s=>s.bag),coupon=useShop(s=>s.coupon)
  const [step,setStep]=useState(0),[delivery,setDelivery]=useState('standard'),[method,setMethod]=useState('cod')
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[pending,setPending]=useState<Created|null>(null),[proof,setProof]=useState<Proof|null>(null)
  const placing=useRef(false)
  const store=useStorefront(),navigate=useNavigate(),quote=useQuote(bag,coupon,delivery)
  const saved=useQuery({queryKey:['addresses',user?.id],queryFn:()=>api<Address[]>('/account/addresses'),enabled:!!user})
  const {register,trigger,getValues,setValue,formState:{errors}}=useForm<CheckoutFields>({resolver:zodResolver(schema),defaultValues:{...emptyAddress,email:user?.email??'',name:user?.name??''}})
  useEffect(()=>{if(user&&!getValues('email'))setValue('email',user.email)},[user,getValues,setValue])
  useEffect(()=>{if(store.data&&!store.data.store.cod&&store.data.online_payment)setMethod('razorpay')},[store.data])
  async function goNext(){
    setError('')
    if(step===0&&!await trigger('email'))return
    if(step===1&&!await trigger(fields.map(field=>field[0])))return
    if(step===3&&((method==='cod'&&store.data?.store.cod===false)||(method==='razorpay'&&!store.data?.online_payment))){setError('Choose an available payment method.');return}
    setStep(step+1)
  }
  function finish(order:Order){
    sessionStorage.setItem('devil-confirmation',JSON.stringify(order))
    sessionStorage.removeItem(checkoutAttemptStorage)
    useShop.setState({bag:[],coupon:'',cartOpen:false})
    navigate('/order-confirmation/'+order.reference,{replace:true})
  }
  async function verify(created:Created,value:Proof){
    setBusy(true);setError('')
    try{finish(await api<Order>('/checkout/verify','POST',{reference:created.order.reference,...value}))}
    catch(e){setProof(value);setError(errorText(e)+' Order reference: '+created.order.reference)}
    finally{setBusy(false)}
  }
  async function place(){
    if(placing.current||busy||(!quote.data&&!pending))return
    placing.current=true
    setError('');setBusy(true)
    let popupOpen=false
    try{
      const value=getValues(),{email,...address}=value
      if(method==='razorpay')await razorpayScript()
      await afterBagSync()
      const items=itemsForApi(bag).sort((a,b)=>a.variant_id-b.variant_id)
      const payload={email:email.toLowerCase(),address,items,delivery,method,coupon}
      const request_key=await checkoutRequestKey(payload)
      const created=await api<Created>('/checkout/orders','POST',{...payload,request_key})
      const gateway=created.razorpay
      if(!gateway){
        if(['expired','cancelled'].includes(created.order.status)){
          sessionStorage.removeItem(checkoutAttemptStorage)
          setPending(null)
          setProof(null)
        }
        if(!['confirmed','processing','shipped','delivered'].includes(created.order.status))throw new Error('Order '+created.order.reference+' is '+(statuses[created.order.status]??created.order.status)+'.')
        finish(created.order);return
      }
      setPending(created)
      if(proof){await verify(created,proof);return}
      if(!window.Razorpay)throw new Error('Razorpay is unavailable.')
      let verifying=false
      const popup=new window.Razorpay({...gateway,currency:'INR',name:'The Devil Store',description:created.order.reference,prefill:{name:address.name,email,contact:address.phone},
        handler:value=>{
          if(verifying)return
          verifying=true
          void verify(created,value).finally(()=>{placing.current=false})
        },
        modal:{ondismiss:()=>{
          if(verifying)return
          placing.current=false
          setBusy(false);setError('Payment was cancelled. You can retry with the same order reference.')
        }}})
      popup.on('payment.failed',()=>{if(!verifying)setError('The payment did not go through. Retry in the payment window or close it and try again.')})
      popup.open()
      popupOpen=true
    }catch(e){setError(errorText(e))}
    finally{if(!popupOpen){placing.current=false;setBusy(false)}}
  }
  const address=getValues()
  if(!bag.length)return <Empty title="YOUR BAG IS EMPTY" body="Add something to your bag to start checkout."/>
  return <><Meta title="Checkout"/><div className="page-hero"><div className="shell"><div className="eyebrow"><ShoppingBag size={14}/> THE DEVIL STORE</div><h1>CHECKOUT</h1></div></div><section className="shell section two-col checkout-grid">
    <div><ol className="checkout-steps">{steps.map((label,i)=><li aria-current={i===step?'step':undefined} key={label} className={i===step?'current':i<step?'done':''}><button type="button" disabled={i>=step||!!pending} onClick={()=>setStep(i)}><span>{i<step?<Check className="check-enter" size={14}/>:i+1}</span>{label}</button></li>)}</ol>
    <form className="panel checkout-step form-stack" aria-busy={busy} noValidate onSubmit={e=>{e.preventDefault();void(step<4?goNext():place())}}>
      <div className="checkout-fields feedback-enter" key={step}>
      <h2>{steps[step]}</h2>
      {step===0&&<><label>Email address<input type="email" autoComplete="email" {...register('email')}/><small className="field-error">{errors.email?.message}</small></label>{!user&&<p>Have an account? <Link className="plain-link" to="/login?next=/checkout">Sign in</Link></p>}</>}
      {step===1&&<>{!!saved.data?.length&&<label>Use a saved address<select defaultValue="" onChange={e=>{const a=saved.data?.find(a=>String(a.id)===e.target.value);if(a)for(const [key] of fields)setValue(key,a[key],{shouldValidate:true})}}><option value="">Enter a new address</option>{saved.data.map(a=><option value={a.id} key={a.id}>{a.name} · {a.line1}, {a.city}</option>)}</select></label>}<AddressInputs register={register} errors={errors}/></>}
      {step===2&&<div className="choice-list"><label className="check"><input type="radio" name="delivery" checked={delivery==='standard'} onChange={()=>setDelivery('standard')}/>Standard delivery <span>{bagSubtotal(bag)>=(store.data?.store.free_shipping??1999)?'Free':inr(store.data?.store.shipping??99)}</span></label><label className="check"><input type="radio" name="delivery" checked={delivery==='express'} onChange={()=>setDelivery('express')}/>Express delivery <span>{inr(store.data?.store.express??179)}</span></label></div>}
      {step===3&&<div className="choice-list">{store.data?.store.cod!==false&&<label className="check"><input type="radio" name="payment" checked={method==='cod'} onChange={()=>setMethod('cod')}/>Cash on delivery</label>}{store.data?.online_payment&&<label className="check"><input type="radio" name="payment" checked={method==='razorpay'} onChange={()=>setMethod('razorpay')}/>Online payment with Razorpay</label>}{store.data?.store.cod===false&&!store.data.online_payment&&<p>Payments are unavailable. Please contact customer support.</p>}</div>}
      {step===4&&<div className="checkout-address"><p><strong>{address.name}</strong><br/>{address.line1}{address.line2&&', '+address.line2}<br/>{address.city}, {address.state} {address.pin}<br/>{address.phone} · {address.email}</p><p>{delivery==='standard'?'Standard delivery':'Express delivery'} · {method==='cod'?'Cash on delivery':'Razorpay'}</p>{pending&&<p>Payment reference <b>{pending.order.reference}</b></p>}</div>}
      </div><StatusMessage error={error}/><div className="button-row">{step>0&&!pending&&<button type="button" className="btn outline" onClick={()=>setStep(step-1)}><ArrowLeft size={16}/> BACK</button>}<button className="btn red" disabled={busy||(step===4&&!quote.data&&!pending)}>{busy?'PLEASE WAIT':step<4?'CONTINUE':proof?'VERIFY PAYMENT':pending?'RETRY PAYMENT':method==='cod'?'PLACE ORDER':'PAY WITH RAZORPAY'} {busy?<LoaderCircle className="loading-icon" size={17} aria-hidden/>:<ArrowRight size={17}/>}</button></div>
    </form></div>
    <aside className="panel order-summary"><h2>YOUR ORDER</h2>{bag.map(({variant_id,product,quantity})=><div className="summary-item" key={variant_id}><Photo sizes="43px" src={product.images[0]?.url} alt={product.name}/><div>{product.name}<small>{product.variants.find(v=>v.id===variant_id)?.size} · Qty {quantity}</small></div><b>{inr(price(product)*quantity)}</b></div>)}{!pending&&<CouponForm/>}{quote.data&&<TotalsView totals={quote.data}/>}<StatusMessage error={quote.error}/></aside>
  </section></>
}

export function OrderReceipt({order}:{order:Order}){
  return <div className="receipt"><div className="receipt-head"><div><strong>{order.reference}</strong><p>{new Date(order.created_at+'Z').toLocaleDateString('en-IN',{dateStyle:'medium'})}</p></div><span className="chip">{statuses[order.status]??order.status}</span></div><p>{order.address.name}<br/>{order.address.line1}{order.address.line2&&', '+order.address.line2}<br/>{order.address.city}, {order.address.state} {order.address.pin}<br/>{order.email}</p><p>{statuses[order.payment.status]??order.payment.status}</p><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead><tbody>{order.items.map(item=><tr key={item.sku}><td>{item.name}<small>{item.size} / {item.color} · {item.sku}</small></td><td>{item.quantity}</td><td>{inr(item.price)}</td></tr>)}</tbody></table><TotalsView totals={order}/></div>
}
export function Confirmation(){
  const {reference}=useParams(),user=useUser(s=>s.user)
  let local:Order|null=null
  try{local=JSON.parse(sessionStorage.getItem('devil-confirmation')??'null') as Order|null}catch{local=null}
  const query=useQuery({queryKey:['confirmation',reference],queryFn:()=>api<Order>('/orders/'+reference),enabled:!!user&&local?.reference!==reference,retry:false})
  const order=local?.reference===reference?local:query.data
  return <><Meta title="Order confirmation"/><section className="shell section confirmation"><div className="eyebrow">THE DEVIL STORE</div><h1 className={order?'confirmation-enter':undefined}>{order?'ORDER CONFIRMED':'ORDER CONFIRMATION'}</h1>{order?<><p className="feedback-enter">Thank you for your order. Keep this reference for support.</p><div className="panel feedback-enter"><OrderReceipt order={order}/></div></>:<p>{query.isLoading&&user?'Loading your order…':'Sign in to find your order history, or contact support with your reference.'}</p>}<div className="button-row"><Link className="btn light" to="/shop">CONTINUE SHOPPING <ArrowUpRight size={17}/></Link>{user&&<Link className="btn outline" to="/account/orders">MY ORDERS</Link>}</div></section></>
}

