import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/500.css'
import '@fontsource/dm-sans/600.css'
import '@fontsource/dm-sans/700.css'
import './style.css'
import { hydrateShop, refresh, setAuth, usesExternalApi } from './data'
import Layout from './layout'
import Home from './home'
import { Empty, Loading, Meta } from './ui'
import Recent, { useRecentSync } from './recent'

const Shop=lazy(()=>import('./shop'))
const Product=lazy(()=>import('./product'))
const Collections=lazy(()=>import('./shop').then(m=>({default:m.Collections})))
const Wishlist=lazy(()=>import('./shop').then(m=>({default:m.Wishlist})))
const Cart=lazy(()=>import('./checkout').then(m=>({default:m.Cart})))
const Checkout=lazy(()=>import('./checkout').then(m=>({default:m.CheckoutPage})))
const Confirmation=lazy(()=>import('./checkout').then(m=>({default:m.Confirmation})))
const Auth=lazy(()=>import('./account').then(m=>({default:m.AuthPage})))
const Account=lazy(()=>import('./account').then(m=>({default:m.AccountLayout})))
const AccountHome=lazy(()=>import('./account').then(m=>({default:m.AccountHome})))
const Addresses=lazy(()=>import('./account').then(m=>({default:m.Addresses})))
const Profile=lazy(()=>import('./account').then(m=>({default:m.Profile})))
const Orders=lazy(()=>import('./account').then(m=>({default:m.Orders})))
const Order=lazy(()=>import('./account').then(m=>({default:m.OrderDetail})))
const Support=lazy(()=>import('./support').then(m=>({default:m.Support})))
const Contact=lazy(()=>import('./support').then(m=>({default:m.Contact})))
const Admin=lazy(()=>import('./admin'))
const Lookbook=lazy(()=>import('./lookbook'))
const LookbookDetail=lazy(()=>import('./lookbook').then(m=>({default:m.LookbookDetail})))
const queryClient=new QueryClient({defaultOptions:{queries:{retry:1,staleTime:30_000,refetchOnWindowFocus:false}}})
const shopRoutes=['shop','men','women','unisex','new-arrivals','best-sellers','trending','search','collections/:slug']
const authRoutes=['login','register','forgot-password','reset-password']
const supportRoutes=['about','faq','size-guide','shipping','returns','privacy','terms']
class Boundary extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<section className="shell section"><h1>THE STORE COULDN’T LOAD</h1><p>Please reload to try again.</p><button className="btn light" onClick={()=>window.location.reload()}>RELOAD PAGE</button></section>:this.props.children}
}
function App(){
  useRecentSync()
  useEffect(()=>{
    if(!usesExternalApi()&&!document.cookie.split('; ').some(cookie=>cookie==='devil_session=1')){setAuth(null);return}
    void refresh().then(auth=>{if(auth)void hydrateShop().catch(()=>undefined)})
  },[])
  return <Suspense fallback={<div className="shell section"><Loading/></div>}><Routes>
    <Route path="/admin/:section?/:id?/:action?" element={<Admin/>}/>
    <Route element={<Layout/>}>
      <Route index element={<Home/>}/>
      {shopRoutes.map(path=><Route key={path} path={path} element={<Shop/>}/>)}
      <Route path="collections" element={<Collections/>}/>
      <Route path="lookbook" element={<Lookbook/>}/>
      <Route path="lookbook/:slug" element={<LookbookDetail/>}/>
      <Route path="recently-viewed" element={<Recent/>}/>
      <Route path="product/:slug" element={<Product/>}/>
      <Route path="wishlist" element={<Wishlist/>}/>
      <Route path="cart" element={<Cart/>}/>
      <Route path="checkout" element={<Checkout/>}/>
      <Route path="order-confirmation/:reference" element={<Confirmation/>}/>
      {authRoutes.map(path=><Route key={path} path={path} element={<Auth key={path} mode={path}/>}/>)}
      <Route path="account" element={<Account/>}>
        <Route index element={<AccountHome/>}/>
        <Route path="orders" element={<Orders/>}/>
        <Route path="orders/:reference" element={<Order/>}/>
        <Route path="addresses" element={<Addresses/>}/>
        <Route path="profile" element={<Profile/>}/>
      </Route>
      {supportRoutes.map(path=><Route key={path} path={path} element={<Support/>}/>)}
      <Route path="contact" element={<Contact/>}/>
      <Route path="*" element={<><Meta title="Page not found" noIndex/><Empty level={1} title="PAGE NOT FOUND" body="This page may have moved or is no longer available." to="/" action="BACK TO HOME"/></>}/>
    </Route>
  </Routes></Suspense>
}
createRoot(document.getElementById('root')!).render(<Boundary><BrowserRouter><QueryClientProvider client={queryClient}><MotionConfig reducedMotion="user"><App/></MotionConfig></QueryClientProvider></BrowserRouter></Boundary>)

