import VisualizationColorsPreview from './VisualizationColorsPreview.vue';
export default {
 title:'Foundations/Visualization colors',component:VisualizationColorsPreview,
 parameters:{layout:'padded',docs:{description:{component:'Twenty accents, each with three translucent fills. Light accents follow the supplied palette; dark accents are adapted for dark surfaces. Main blue accents are preserved. Low/medium/high fills use ~15/75/85% in light and ~25/75/90% in dark. The rule-traffic chart uses medium. Teal/violet retain HTTP/UDP semantics. Examples are synthetic and include labels, line styles and markers.'}}},
 argTypes:{compare:{control:'boolean'},mode:{control:'select',options:['all','palette','examples','ping']}}
};
export const Palette={args:{mode:'palette'}};
export const LightTheme={args:{mode:'all'},globals:{theme:'light'}};
export const DarkTheme={args:{mode:'all'},globals:{theme:'dark'}};
export const CompareThemes={args:{mode:'palette',compare:true}};
export const ChartExamples={args:{mode:'examples'}};
export const Ping={args:{mode:'ping'}};
