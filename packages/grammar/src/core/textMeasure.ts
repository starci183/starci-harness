/** The length of a label in characters of the 14 type: a full-width character (Chinese, Japanese, Korean) is two. */
export const textLength = (text: string): number =>
    Array.from(text).reduce((sum, char) => sum + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/u.test(char) ? 2 : 1), 0)

/** An amount keeps its currency and a time its date: the space inside "2.450.000 ₫" and "15:00 20/12/2026" never breaks. Anything but a string is returned as it is. */
export const keepUnit = <Value,>(value: Value): Value | string =>
    typeof value === "string" ? value.replace(/(\d) (?=(?:₫|đ|đồng|VND|VNĐ|USD|EUR|\$|€|£|¥)(?!\p{L}))/gu, "$1\u00a0").replace(/(\d{1,2}:\d{2}) (?=\d{1,2}[/.-]\d{1,2}(?!\d))/gu, "$1\u00a0") : value
