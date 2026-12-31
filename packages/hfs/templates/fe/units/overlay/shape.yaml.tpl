title: "{{title}}"
area: {{area}}
at: /
purpose: "A reader does {{title}} without leaving the page."
parts:
  shell:
    title: "The {{kindName}} with its title and its decision"
    actions: [Cancel, Save]
    component: {{shell}}
    why: The task is short and the page behind stays
  body:
    title: "{{bodyTitle}}"
    component: {{bodyComponent}}
shapes:
  open:
    title: Open
    has: [shell, body]
considered: []
review: null
