function NullableBadge({ schema }) {
  if (schema?.nullable !== true) return null

  return (
    <span className="param-nullable" title="可空" aria-label="可空">
      ?
    </span>
  )
}

export default NullableBadge
