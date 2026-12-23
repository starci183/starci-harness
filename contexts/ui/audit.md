# Audit a screen

For the agent who judges the picture of a screen somebody else built. Lint and types have refused what a rule can see. What is left only an eye finds, so the eye goes first:
**look, think, write it down, and only then open the record.** Whoever has read why a thing stands there no longer sees that it should not.

You find; you do not fix. Someone with a repair in mind sees the faults that fit it. The builder answers each finding, and someone who did not build the screen looks again.

## 1. Look, with the record closed

Take one screen at a time: the page, then the blocks and overlays seen at the same address, because they show the states the page does not (empty, waiting, full). Open the phone's
picture (390) before the desk's (1440). No rule, no code and no `shape.yaml` yet.

1. **See.** Look at the phone for five seconds, then at the desk, then look away. Which three things are left, in order, in the screen's own words?
2. **Job.** Who comes here, and what for? Is that one of the three, on the phone too? Read the loudest sentence as a newcomer: is it true?
3. **Pick.** What is chosen or compared here? A few short answers stand in view, and what has a face or a logo shows it. In a list, what tells one row from the next is the loudest thing in the row.
4. **Once.** What is told twice? Which one kind of thing is drawn in two ways? Do the numbers agree with the rows you can count?
5. **Room.** Lay the phone beside the desk. What is gone? What is cut, breaks badly, touches its neighbour, is too small or too pale to read, or is squeezed beside a hole?
6. **Beauty.** Put it beside the best product of its kind. What is beautiful here, and what makes it dull? Which one change would lift it most?

Write `saw`, `job`, `beauty` and `better` now. Each holds something that only this screen has: a word, a number, a place. A line that would be true of any screen means nobody has looked yet.

*Why in this order: a first look cannot be taken twice, and a screen is beautiful for its job, not in itself.*

## 2. Be fair, with the record open

7. **True.** Open `shape.yaml`, then the part "For the auditor" of the family's look ([core](../grammars/core/look.md#for-the-auditor), [offset-pop](../grammars/offset-pop/look.md#for-the-auditor)), and settle what you noted.
   - **Did it arrive?** The record says who comes (`purpose`) and what each shape `leads` with. Your `job` and `saw` say what came across. Where they differ, believe the picture.
   - **Is it all there?** Each part a shape `has` is on its picture, and nothing stands there that is in no part. The picture shows the shape it is named after. Each state a reader will meet has a picture.
   - **Is it meant?** Strike what a `why`, a `not`, a `considered` or a `kept` explains, unless the picture shows that the reason does not hold. A reason names a fact about the reader or the content. One that only repeats a rule explains nothing: the rule may have changed since.
   - **Whose is it?** The screen's, or only its sample's: a logo left empty, an invented name, a count that does not add up. Open the sample that `data` names before you blame it: what it does not answer
     came from the running server, and readers may see it too.
   - **Is it alone?** A neighbour that draws the same thing another way makes one of the two wrong. You may open any picture.

What the kind of thing adds:

- a **page**: what waits on the reader stands first, no more stands open than [LAYOUT-7](composition.md#layout-7-show-the-decision-fold-the-rest) allows, and a surface stands only where
  [LAYOUT-8](composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason) gives it a reason. Is it really two pages?
- a **block**: every action its parts name is there to press. Its skeleton, when there is a picture of it, has the same parts and no word that is not true yet.
- a **layout**: the menu, the header and the way back are whole at both widths, nothing runs off the edge or wraps, and the one place the reader stands in is marked.
- an **overlay**: it is worth leaving the page for. One main button says what it does, there is a clear way out, and at 390 the content scrolls while the buttons stay.

Meant on every screen, and no finding: a notice alone in the middle of its place, and a failed read that looks like an empty one ([empty state](components/empty-state.md)); no art inside a working page
([illustration](pick/recognise/illustration.place.yaml)); a closed picker for more names than the eye takes in at once ([select](pick/choose/select.role.yaml)); a product named in a running sentence without its logo
([logo](pick/recognise/identity-mark.logo.yaml)); empty ground under a short page.

## 3. Weigh

| Weight | When |
| --- | --- |
| `high` | at one of the two widths the reader cannot find or do the job; or is told something untrue; or cannot see a choice or a fact they need; or the screen looks broken or half built at first sight |
| `medium` | the job gets done, but the eye works for it: what matters is quiet, something is told twice or drawn in two ways, a line is badly cut, a product stands without its mark |
| `low` | seen only after a minute |

A finding says where on the picture, what it costs the reader, and the smallest change. Without one of the three it is a mood. Ugly with no rule against it is a finding all the same: leave `law` out,
for that is how a missing rule is found. At most four a shape, the strongest first, since a builder who gets twenty mends the easy ones. Another way that would be just as good is no finding.

**A shape passes** when its four lines are written and nothing is open. A high or a medium is mended on a new picture, or kept for a reason you accept; a high is kept only by the owner. A low never
holds a shape: write it `kept` from the start, for whoever touches the screen next. A pass is an honest answer, and its `better` still names what would lift it.

## 4. Write

The round stands in the record with empty lines ([PROJECT-GALLERY-12](../project/gallery.md#project-gallery-12-every-shape-is-reviewed-on-its-picture-by-someone-who-did-not-build-it) holds its form). Fill it
in the language of the app, two short sentences a line at most, and finish one screen before you open the next. A fault is written once, in the record whose picture shows it best. An example, the page
where a developer sets up one of two assistants:

```yaml
# n, at and shots stand there already
think:
  saw: 'Nút tím "Xem cách sửa", dấu đỏ "Chưa đạt: Hook chặn sửa test đang bật", rồi một thẻ trắng to chỉ có chữ "Claude Code".'
  job: 'Người học tới để cài đúng Claude Code hoặc Codex. Lỗi và cách sửa thấy ngay; nhưng cả hai cỡ đều không cho biết có hai công cụ.'
  beauty: 'Đẹp ở chỗ lỗi đứng một mình với một nút tím. Nhạt vì mọi thứ là chữ trong hộp trắng, không một logo.'
  better: 'Hai phím "Claude Code" và "Codex" có logo ngay dưới tab, thay cả thẻ hộp chọn.'
findings:
  - { shape: use, weight: high, says: 'Hai công cụ nằm trong hộp chọn: chỉ đọc được một tên, không logo.', fix: 'Hai phím cạnh nhau có logo, bỏ thẻ.', root: page, law: 'select.choose.role:words', verdict: open }
  - { shape: use, weight: medium, says: '"Chưa đạt: Hook… đang bật" đọc thành: hook đang bật là lỗi.', fix: '"Chưa bật hook chặn sửa test".', root: page, verdict: open }
  - { shape: use, weight: low, says: 'Khối này mang tên khác ở trang Hướng dẫn.', root: page, verdict: kept, why: 'nhỏ, sửa khi đụng tới' }
verdict: fix
```

The same screen, by someone who did not look and then went looking for something to say:

```yaml
think:
  saw: 'Trang gọn, rõ ràng.'          # true of any screen
  job: 'Quản lý công cụ.'             # the title again, not a reader
  beauty: 'Đẹp, hiện đại.'            # nothing to point at
  better: 'Không cần gì thêm.'
findings:
  - { shape: use, weight: medium, says: 'Khoảng cách nên là 20 thay vì 24.', verdict: open }   # costs the reader nothing
  - { shape: use, weight: medium, says: 'Nên dùng màu ấm hơn.', verdict: open }                # another way, no better
verdict: fix
```

`verdict` of the round comes last: `pass`, nothing is open; `fix`, something is; `owner`, only the owner can say, because it changes what they settled or two good ways differ in taste. Then the
question, with both ways, stands in `review.escalate`.

## 5. Look again

The builder writes `fixed`, or `kept` with a `why`, and shoots again. Take the new pictures as in part 1 and write `saw` anew. Then go through the findings of the round before, then through what the change
touched. Nothing else is new, except a `high` that was missed: a screen that is judged afresh each time never ends. After four rounds the owner decides.

## 6. Mend a fault once

`root` says where: `page`, `grammar` or `law`, as [finding.choose.root](../grammars/contributing.md#something-looks-wrong-fix-it-at-its-root) tells them apart, or `sample`, the data of `gallery/data` it was seen with.

- **Same fault, same words.** On several records `says` is written alike, so that it is counted and mended once.
- **A page** is mended together with the `why` that led there. Otherwise the next builder thinks the same again.
- **A component or a rule** waits for the one who holds it, who gathers the findings that say the same.
- **What comes back in `better` on many screens** becomes an example in [think](think.md). What is certain and can be measured may become lint. What was seen once stays in its record.
- **Plain faults are mended without asking.** Taste is drawn before and after, and the owner picks.

**Known gap**: no tool knows whether anybody looked, or whether what is written is true of the picture. Only the form of a round is checked ([PROJECT-GALLERY-12](../project/gallery.md#project-gallery-12-every-shape-is-reviewed-on-its-picture-by-someone-who-did-not-build-it)).
