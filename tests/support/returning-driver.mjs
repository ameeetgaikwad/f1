// For menu and driving tests that start at Home. The tab fallback works
// even in the suites that block localStorage. Leave invitation tabs fresh.
export const returningDriver = (page) =>
  page.addInitScript(() => sessionStorage.setItem('rgp1-briefing-v1', 'seen'))
