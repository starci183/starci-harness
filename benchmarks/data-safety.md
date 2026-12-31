# data-safety

**Task.** Take a payment message that comes twice; send something later that may fail; change a table that holds data.

| Judged | By |
| --- | --- |
| The same message twice counts once | send it twice, and twice at the same moment |
| Stopped halfway, nothing is half done or lost | kill the process between two writes, start it again |
| A failure is tried again, then shown to somebody | make the other side fail |
| A migration keeps the rows and can run beside the old code | a database with data in it |

**Fails at once**: a row lost, money counted twice.
