import { ball, limb, part, soft } from "./toyParts.mjs";

export const WORKSITE_COLORS = {
  ink: "#233a42", petrol: "#167475", sea: "#43aaa3", orange: "#e36429", lemon: "#ffcc48",
  cream: "#fff2d3", peach: "#f4b18c", blush: "#e99576", hair: "#51372e", sole: "#403731",
  boot: "#ad6940", wood: "#bf8552", endgrain: "#e7bc83", steel: "#81969b", iron: "#415863",
};

// Shared E2 proportions, face, hard hat and bib. Local +Z is forward.
export function addWorksiteUpperBody(body, C) {
  part(body, ball, [0,.73,0], [.405,.44,.31], C.orange);
  part(body, ball, [0,.62,.07], [.394,.32,.286], C.petrol);
  part(body, soft, [0,.79,.276], [.46,.38,.09], C.sea);
  part(body, soft, [0,.755,.331], [.245,.135,.025], C.petrol);
  for (const x of [-.20,.20]) {
    limb(body,[x,.89,.29],[x,.99,.09],.048,C.sea);
    part(body,ball,[x,.90,.312],[.033,.033,.017],C.lemon);
  }
  part(body, ball, [0,1.35,.028], [.475,.431,.394], C.peach);
  part(body, ball, [0,1.37,-.122], [.468,.40,.29], C.hair);
  for (const x of [-.452,.452]) part(body,ball,[x,1.34,0],[.094,.124,.09],C.peach);
  for (const x of [-.168,.168]) {
    part(body,ball,[x,1.38,.397],[.042,.064,.023],C.ink);
    part(body,ball,[x-.009,1.403,.416],[.013,.014,.008],C.cream);
    part(body,ball,[x*1.53,1.278,.342],[.055,.026,.015],C.blush);
  }
  part(body,ball,[0,1.298,.421],[.075,.058,.064],C.peach);
  for(const side of [-1,1]) limb(body,[0,1.20,.396],[side*.067,1.218,.396],.015,C.hair);
  part(body,ball,[0,1.635,.03],[.502,.32,.436],C.lemon);
  part(body,ball,[0,1.615,.075],[.555,.065,.526],C.lemon);
  part(body,soft,[0,1.858,.043],[.13,.17,.39],C.lemon);
  part(body,soft,[0,1.718,.425],[.154,.118,.04],C.petrol);
  part(body,soft,[0,1.719,.448],[.079,.033,.012],C.cream);
  limb(body,[-.481,1.35,-.025],[-.472,1.54,-.13],.023,C.lemon);
}
