/** Спирането е за всички курсове, ако не е посочен един: при проблем няма време за адреси. Отварянето винаги е за един. */
export function salesSql(open, slug) {
  if (slug !== undefined && !/^[a-z0-9-]+$/.test(slug)) throw new Error('адресът на курса е само с малки латински букви, цифри и тирета');
  if (open && !slug) throw new Error('посочете кой курс се отваря');
  const where = slug ? ` WHERE slug = '${slug}'` : '';
  return `UPDATE courses SET sales_open = ${open ? '1, sales_opened_at = COALESCE(sales_opened_at, unixepoch())' : '0'}${where} RETURNING slug, sales_open, is_published`;
}
