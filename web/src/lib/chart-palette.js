// Shared categorical palette; all color values live in chart-colors.css.
export const chartPalette=[
  {
    "key": "blue",
    "name": "chart.color.blue"
  },
  {
    "key": "emerald",
    "name": "chart.color.emerald"
  },
  {
    "key": "amber",
    "name": "chart.color.amber"
  },
  {
    "key": "red",
    "name": "chart.color.red"
  },
  {
    "key": "violet",
    "name": "chart.color.violet"
  },
  {
    "key": "cyan",
    "name": "chart.color.cyan"
  },
  {
    "key": "rose",
    "name": "chart.color.rose"
  },
  {
    "key": "orange",
    "name": "chart.color.orange"
  },
  {
    "key": "indigo",
    "name": "chart.color.indigo"
  },
  {
    "key": "teal",
    "name": "chart.color.teal"
  },
  {
    "key": "lime",
    "name": "chart.color.lime"
  },
  {
    "key": "fuchsia",
    "name": "chart.color.fuchsia"
  },
  {
    "key": "sky",
    "name": "chart.color.sky"
  },
  {
    "key": "pink",
    "name": "chart.color.pink"
  },
  {
    "key": "purple",
    "name": "chart.color.purple"
  },
  {
    "key": "yellow",
    "name": "chart.color.yellow"
  },
  {
    "key": "green",
    "name": "chart.color.green"
  },
  {
    "key": "crimson",
    "name": "chart.color.crimson"
  },
  {
    "key": "cobalt",
    "name": "chart.color.cobalt"
  },
  {
    "key": "graphite",
    "name": "chart.color.graphite"
  }
];
export const chartSeriesOrder=['blue','amber','emerald','violet',...chartPalette.map(item=>item.key).filter(key=>!['blue','amber','emerald','violet'].includes(key))];
