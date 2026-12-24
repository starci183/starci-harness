# The extra steps of a visible change

A change a reader of the app can see adds these steps to [`/starci`](../SKILL.md). The order and what each step must hold are
[PROJECT-GALLERY-7](../../../contexts/project/gallery.md#project-gallery-7-a-ui-change-goes-board-first-then-code-then-the-gallery-then-one-review).

1. **Read the brand** ([PROJECT-BRAND-3](../../../contexts/project/brand.md#project-brand-3-a-design-or-image-brief-reads-the-brand-folder-first)).
2. **Draw** or adjust the screen's canvas page with [`/design`](../../design/SKILL.md).
3. **Think, then place every region** ([think.md](../../../contexts/ui/think.md), whose answers are the lines of the page's `shape.yaml`; [LAYOUT-7](../../../contexts/ui/composition.md#layout-7-show-the-decision-fold-the-rest)).
4. **Read** in the [reading order](../../../contexts/ui/README.md#reading-order), with the app's own grammar (`hfs.json` `sides.fe.grammar`).
5. **Code** the drawn frames, record the page's status
   ([PROJECT-GALLERY-6](../../../contexts/project/gallery.md#project-gallery-6-an-area-can-be-drawn-before-code-the-design-canvas-mirrors-the-gallery-and-records-each-screens-design-status) item 5),
   then continue with `/starci` steps 5 to 7: check, land, look on dev.
6. **Shoot** every screen the change reaches: `starci gallery shoot`. The owner's look on dev comes before a screen's record
   ([PROJECT-GALLERY-10](../../../contexts/project/gallery.md#project-gallery-10-a-screens-lane-brief-maps-it-to-the-grammar-first-and-its-screenyaml-waits-for-the-owners-ok))
   (a gallery of shapes: [PROJECT-GALLERY-12](../../../contexts/project/gallery.md#project-gallery-12-every-shape-is-reviewed-on-its-picture-by-someone-who-did-not-build-it)).
7. **Open the review round** and give the printed brief to an agent that did not build it:
   `starci shape review <kind>s/<Name> --builder <model> --reviewer <model>`, or for a screen
   `starci audit run <area>/<screen> --builder <agent>`.
8. **Settle** each finding, shoot again and open the next round, until the round rules of PROJECT-GALLERY-8 or -12 are met.
9. **Sync the canvas** to the code, set the page's last status and land.
