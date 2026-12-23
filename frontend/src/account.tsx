import { useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowUpRight } from 'lucide-react'
import { api, errorText, hydrateShop, inr, logout, type Address, type Order, type User, setAuth, statuses, useShop, useUser } from './data'
import { AddressEditor, OrderReceipt } from './checkout'
import { Empty, Loading, Meta, StatusMessage } from './ui'

const formSchema=z.object({name:z.string().optional(),email:z.string().optional(),password:z.string().optional()})
type FormFields=z.infer<typeof formSchema>
const authPages:Record<string,{title:string;copy:string;button:string;endpoint:string}>={
  login:{title:'SIGN IN',copy:'Access your orders, addresses and saved pieces.',button:'SIGN IN',endpoint:'login'},
  register:{title:'CREATE ACCOUNT',copy:'Keep your orders and saved pieces in one place.',button:'CREATE ACCOUNT',endpoint:'register'},
  'forgot-password':{title:'RESET YOUR PASSWORD',copy:'Enter your email to receive a password reset link.',button:'SEND RESET LINK',endpoint:'forgot'},
  'reset-password':{title:'CHOOSE A NEW PASSWORD',copy:'Use at least 12 characters for your new password.',button:'SAVE PASSWORD',endpoint:'reset'},
  'admin-login':{title:'STORE ADMIN',copy:'Sign in with your store operator account.',button:'SIGN IN',endpoint:'login'}
}
export function AuthPage({mode}:{mode:string}){
  const entry=authPages[mode],navigate=useNavigate(),[params]=useSearchParams()
  const [error,setError]=useState(''),[result,setResult]=useState('')
  const {register,handleSubmit,formState:{isSubmitting}}=useForm<FormFields>({resolver:zodResolver(formSchema)})
  const isAdmin=mode==='admin-login',showEmail=mode!=='reset-password',showPassword=mode!=='forgot-password',showName=mode==='register'
  const next=params.get('next')??'/account'
  return <section className="auth-page"><Meta title={entry.title}/><div className="panel auth-card"><p className="eyebrow">THE DEVIL STORE</p><h1>{entry.title}</h1><p>{entry.copy}</p>
    <form className="form-stack" onSubmit={handleSubmit(async value=>{
      setError('');setResult('')
      try {
        if(mode==='forgot-password'){await api('/auth/forgot','POST',{email:value.email});setResult('If the email matches an account, a reset link will be sent.');return}
        if(mode==='reset-password'){await api('/auth/reset','POST',{token:params.get('token')??'',password:value.password});navigate('/login',{replace:true});useShop.getState().toast('Password changed. Sign in with your new password.');return}
        const auth=await api<{user:User;access_token:string}>('/auth/'+entry.endpoint,'POST',value)
        setAuth(auth)
        if(isAdmin&&auth.user.role!=='admin'){await logout();setError('Administrator access is required.');return}
        if(!isAdmin)await hydrateShop().catch(()=>useShop.getState().toast('Your saved items are available on this device. Sync failed.'))
        navigate(isAdmin?'/admin':next.startsWith('/')&&!next.startsWith('//')?next:'/account',{replace:true})
      }catch(e){setError(errorText(e))}
    })}>
    {showName&&<label>Full name<input autoComplete="name" required minLength={2} maxLength={120} {...register('name')}/></label>}
    {showEmail&&<label>Email<input type="email" autoComplete="email" required maxLength={254} {...register('email')}/></label>}
    {showPassword&&<label>{mode==='reset-password'?'New password':'Password'}<input type="password" autoComplete={showName||mode==='reset-password'?'new-password':'current-password'} required minLength={showName||mode==='reset-password'?12:1} maxLength={128} {...register('password')}/></label>}
    <StatusMessage error={error}/>{result&&<p role="status">{result}</p>}<button className="btn light" disabled={isSubmitting}>{entry.button} <ArrowUpRight size={17}/></button></form>
    {!isAdmin&&<div className="auth-links">{mode==='login'?<><Link to="/forgot-password">Forgot password?</Link><Link to="/register">Create account</Link></>:<Link to="/login">Back to sign in</Link>}</div>}
  </div></section>
}
const accountLinks=[['Overview','/account'],['My orders','/account/orders'],['Address book','/account/addresses'],['Profile settings','/account/profile'],['Wishlist','/wishlist']]
export function AccountLayout(){
  const {user,ready}=useUser(),location=useLocation(),navigate=useNavigate()
  const [error,setError]=useState('')
  if(!ready)return <div className="shell section"><Loading/></div>
  if(!user)return <Navigate replace to={'/login?next='+encodeURIComponent(location.pathname)}/>
  return <><div className="page-hero"><div className="shell"><div className="eyebrow">CUSTOMER ACCOUNT</div><h1>MY ACCOUNT</h1><p>{user.name}</p></div></div><section className="shell section account-grid"><aside className="account-nav">{accountLinks.map(([label,to])=><Link key={to} className={location.pathname===to?'active':''} to={to}>{label}</Link>)}{user.role==='admin'&&<Link to="/admin">Admin dashboard</Link>}<button onClick={async()=>{try{await logout();navigate('/')}catch(e){setError(errorText(e))}}}>Sign out</button><StatusMessage error={error}/></aside><div><Outlet/></div></section></>
}
export function AccountHome(){
  return <><Meta title="My account"/><h2>ACCOUNT OVERVIEW</h2><div className="account-tiles">{accountLinks.slice(1,4).map(([title,to])=><Link className="panel" key={to} to={to}>{title}<ArrowUpRight size={17}/></Link>)}</div></>
}
export function Profile(){
  const user=useUser(s=>s.user)!
  const [name,setName]=useState(user.name),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  return <><Meta title="Profile settings"/><h2>PROFILE SETTINGS</h2><form className="form-stack panel" onSubmit={async e=>{
    e.preventDefault();setBusy(true);setError('')
    try{const current=await api<User>('/account','PATCH',{name});useUser.setState({user:current});useShop.getState().toast('Profile updated')}
    catch(e){setError(errorText(e))}
    finally{setBusy(false)}
  }}><label>Full name<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={120} required/></label><label>Email address<input value={user.email} readOnly/></label><StatusMessage error={error}/><button className="btn light" disabled={busy}>SAVE PROFILE</button></form></>
}
export function Addresses(){
  const user=useUser(s=>s.user),cache=useQueryClient()
  const key=['addresses',user?.id]
  const query=useQuery({queryKey:key,queryFn:()=>api<Address[]>('/account/addresses')})
  const [selected,setSelected]=useState<Address|null|undefined>(undefined),[error,setError]=useState('')
  return <><Meta title="Address book"/><div className="section-title"><h2>ADDRESS BOOK</h2><button className="btn outline" onClick={()=>setSelected(null)}>ADD ADDRESS</button></div>
    <StatusMessage error={query.error??error}/>{selected!==undefined&&<div className="panel"><AddressEditor key={selected?.id??'new'} initial={selected??undefined} cancel={()=>setSelected(undefined)} save={async address=>{
      const result=await api<Address[]>('/account/addresses'+(selected?.id?'/'+selected.id:''),selected?.id?'PUT':'POST',address)
      cache.setQueryData(key,result);setSelected(undefined);useShop.getState().toast('Address saved')
    }}/></div>}{query.isLoading?<Loading/>:query.data?.length?<div className="account-tiles">{query.data.map(a=><article className="panel" key={a.id}><strong>{a.name}</strong><p>{a.line1}<br/>{a.city}, {a.state} {a.pin}<br/>{a.phone}</p><div className="button-row"><button className="plain-link" onClick={()=>setSelected(a)}>Edit address</button><button className="plain-link" onClick={async()=>{try{cache.setQueryData(key,await api('/account/addresses/'+a.id,'DELETE'));if(selected?.id===a.id)setSelected(undefined)}catch(e){setError(errorText(e))}}}>Remove</button></div></article>)}</div>:selected===undefined&&<p>You don’t have any saved addresses.</p>}
  </>
}
export function Orders(){
  const user=useUser(s=>s.user),query=useQuery({queryKey:['orders',user?.id],queryFn:()=>api<Order[]>('/orders')})
  return <><Meta title="My orders"/><h2>MY ORDERS</h2><StatusMessage error={query.error}/>{query.isLoading?<Loading/>:query.data?.length?<div className="account-orders">{query.data.map(order=><Link className="panel" to={'/account/orders/'+order.reference} key={order.reference}><div><strong>{order.reference}</strong><p>{statuses[order.status]??order.status}</p></div><b>{inr(order.total)}</b><ArrowUpRight size={18}/></Link>)}</div>:<Empty title="NO ORDERS YET" body="Your order history will appear here."/>}</>
}
export function OrderDetail(){
  const {reference}=useParams(),user=useUser(s=>s.user),query=useQuery({queryKey:['order',reference,user?.id],queryFn:()=>api<Order>('/orders/'+reference),retry:false})
  return <><Meta title="Order details"/><div className="section-title"><h2>ORDER DETAILS</h2><Link className="text-link" to="/account/orders">MY ORDERS <ArrowUpRight size={16}/></Link></div><StatusMessage error={query.error}/>{query.isLoading?<Loading/>:query.data&&<div className="panel"><OrderReceipt order={query.data}/></div>}</>
}

