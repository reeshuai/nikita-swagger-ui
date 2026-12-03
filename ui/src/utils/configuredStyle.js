export function configuredTextStyle(styles, name, theme) {
  const style = styles?.[name]
  if (!style) return undefined
  return {
    color: style.color?.[theme],
    fontSize: style['font-size'],
  }
}
