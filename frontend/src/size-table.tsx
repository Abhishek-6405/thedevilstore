export function SizeTable(){
  return <div className="size-table"><p>Body measurements in centimetres.</p><table><thead><tr><th>Size</th><th>Chest</th><th>Waist</th></tr></thead><tbody>{[['XS','82–88','66–72'],['S','89–95','73–79'],['M','96–102','80–86'],['L','103–109','87–93'],['XL','110–117','94–102']].map(row=><tr key={row[0]}>{row.map(value=><td key={value}>{value}</td>)}</tr>)}</tbody></table></div>
}
