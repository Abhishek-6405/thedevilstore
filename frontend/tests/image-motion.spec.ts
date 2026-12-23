import { expect, test } from '@playwright/test'

test.describe('store images and motion',()=>{
  test.use({viewport:{width:1440,height:950},deviceScaleFactor:2,reducedMotion:'no-preference'})

  test('plays the navigation and card transitions and serves detailed gallery photos',async({page})=>{
    const errors:string[]=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('response',response=>{if(response.status()>=400)errors.push(response.status()+' '+response.url())})
    await page.goto('/')
    const headline=page.getByRole('heading',{level:1})
    await expect(headline).toContainText('NOT MADE')
    await expect(headline.locator('.hero-line-two')).toHaveCSS('animation-delay','0.175s')

    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'SHOP',exact:true}).hover()
    await expect(page.getByRole('link',{name:'UTILITY DIVISION'})).toBeVisible()
    await page.getByRole('button',{name:'Search',exact:true}).click()
    const search=page.getByRole('dialog',{name:'SEARCH THE STORE'})
    await expect(search).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(search).toBeHidden()

    await page.goto('/shop')
    const card=page.locator('.product-card').filter({has:page.getByRole('link',{name:'After Dark Oversized Tee',exact:true})})
    await card.hover()
    await expect(card.locator('.second-image')).toHaveCSS('opacity','1')
    await expect(card.getByRole('button',{name:'QUICK ADD'})).toBeVisible()
    await card.getByRole('button',{name:'QUICK VIEW'}).click()
    await expect(page.getByRole('dialog',{name:'After Dark Oversized Tee'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await card.getByRole('link',{name:'After Dark Oversized Tee',exact:true}).first().click()

    const gallery=page.getByRole('button',{name:'Enlarge product image'})
    const first=gallery.locator('img')
    await expect(first).toHaveAttribute('srcset',/900w|1122w/)
    await expect.poll(()=>first.evaluate(async image=>{
      const response=await fetch((image as HTMLImageElement).currentSrc)
      const bitmap=await createImageBitmap(await response.blob())
      const width=bitmap.width
      bitmap.close()
      return width
    })).toBeGreaterThanOrEqual(900)
    const frame=await gallery.boundingBox()
    await page.getByRole('button',{name:'After Dark Oversized Tee, fabric detail'}).click()
    await expect(gallery.locator('img[alt$="fabric detail"]')).toBeVisible()
    await expect(gallery.locator('img')).toHaveCount(1)
    expect(await gallery.boundingBox()).toEqual(frame)
    await gallery.click()
    await expect(page.getByRole('dialog',{name:'After Dark Oversized Tee'}).locator('img')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    await page.getByRole('button',{name:'M',exact:true}).click()
    await page.getByRole('button',{name:'ADD TO BAG'}).click()
    const bag=page.getByRole('dialog',{name:'YOUR BAG (1)'})
    await expect(bag).toBeVisible()
    await bag.getByRole('button',{name:'Increase After Dark Oversized Tee'}).click()
    await expect(page.getByRole('dialog',{name:'YOUR BAG (2)'})).toBeVisible()
    await page.getByRole('dialog').getByRole('button',{name:'Remove',exact:true}).click()
    await expect(page.getByRole('heading',{name:'YOUR BAG IS EMPTY'})).toBeVisible()
    expect(errors).toEqual([])
  })

  test('animates dashboard metrics and a populated chart after admin login',async({page})=>{
    const email=process.env.TEST_ADMIN_EMAIL,password=process.env.TEST_ADMIN_PASSWORD
    test.skip(!email||!password,'Set the local admin credentials to verify dashboard motion.')
    await page.route('**/api/admin/metrics?*',async route=>{
      const response=await route.fetch()
      expect(response.ok()).toBeTruthy()
      const data=await response.json()
      await route.fulfill({response,json:{...data,revenue:3400,daily:[
        {date:'2026-12-20',value:1000},{date:'2026-12-21',value:2400}
      ]}})
    })
    await page.goto('/admin/login')
    await page.getByLabel('Email',{exact:true}).fill(email!)
    await page.getByLabel('Password',{exact:true}).fill(password!)
    await page.getByRole('button',{name:'SIGN IN'}).click()
    const count=page.locator('.metric-value-display').first()
    await expect(count).toHaveText('₹3,400')
    await expect(page.locator('.chart i').first()).toHaveCSS('animation-name','grow-inline')
    await expect(page.locator('.chart i').first()).toHaveCSS('transform-origin',/^0px /)
  })
})

test('uses smaller image candidates and skips entrance effects on reduced-motion mobile',async({page})=>{
  await page.setViewportSize({width:375,height:820})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  await expect(page.locator('.hero-line-two')).toHaveCSS('animation-delay','0s')
  const hero=page.locator('.hero-image img')
  await expect.poll(()=>hero.evaluate(image=>(image as HTMLImageElement).currentSrc)).toMatch(/hero-mobile-480\.webp/)
  await page.getByRole('button',{name:'Open navigation'}).click()
  const drawer=page.getByRole('dialog',{name:'MENU'})
  await expect(drawer).toBeVisible()
  await expect(drawer).toHaveCSS('transform','none')
  await drawer.getByRole('link',{name:'WOMEN',exact:true}).click()
  await expect(page.getByRole('heading',{name:'WOMEN',exact:true})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375)
})

