title: "{{title}}"
area: {{area}}
at: /{{route}}
purpose: "A reader opens {{title}} here."
parts:
  band:
    title: The title of the page
    place: frame
    component: Page
    why: The title and the trail say where the reader is
  content:
    title: "{{contentTitle}}"
    place: open
    component: {{contentComponent}}
    why: "{{contentWhy}}"
shapes:
  page:
    title: The page
    has: [band, content]
    loading: true
considered: []
review: null
