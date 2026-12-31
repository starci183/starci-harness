title: "{{title}} failure"
area: {{area}}
at: /{{route}}
purpose: "A reader of {{title}} whose page failed to draw tries it again."
parts:
  band:
    title: The title of the page
    place: frame
    component: Page
    why: The page stays, so the reader still knows where they are
  notice:
    title: What failed and the retry
    place: open
    actions: [Try again]
    component: Alert
    why: The reader needs to know the page failed and needs a way on
shapes:
  page:
    title: The failed page
    has: [band, notice]
    loading: false
considered: []
review: null
