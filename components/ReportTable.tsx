export function ReportTable({ label, headings, rows }: { label: string; headings: string[]; rows: (string | number)[][] }) {
  return <div className="report-table-wrap" tabIndex={0} role="region" aria-label={`${label}, cuộn ngang khi cần`}>
    <table className="report-table"><caption className="sr-only">{label}</caption><thead><tr>{headings.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => column === 0 ? <th scope="row" key={column}>{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}
