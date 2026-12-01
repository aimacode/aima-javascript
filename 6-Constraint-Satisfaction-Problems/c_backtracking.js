import { CSP, parseNeighbors, differentValuesConstraint } from '../aima/csp.js';
import { shuffleArray, traceBacktracking } from './backtracking.js';

const colorNames = {
  'r': 'Red',
  'g': 'Green',
  'b': 'Blue'
};

class SmallAustraliMap {
  constructor(selector, h, w) {
    this.selector = selector;
    this.h = h;
    this.w = w;
  }

  init(problem) {
    this.map = new AustraliaMapDiagram(this.selector, this.h, this.w);
    this.map.territories = [
      ['WA', '#WA', 1 / 8, 1 / 4],
      ['NT', '#NT', 1 / 3.75, 1 / 6],
      ['SA', '#SA', 1 / 3.75, 1 / 3.5],
      ['Q', '#Q', 1 / 2.25, 1 / 5.5],
      ['NSW', '#NSW', 1 / 2.25, 1 / 3],
      ['V', '#V', 1 / 2.45, 1 / 2.45],
      ['T', '#T', 1 / 2.20, 1 / 2]
    ];
    this.map.init(problem);
    this.hidePalette();
    this.removeClick();
    this.selector.select('svg').append('text')
      .attr('class', 'assigned-value')
      .attr('x', 0)
      .attr('y', this.h / 1.5)
      .style('font-size', '22')
      .text(``);
  }

  color(assignment) {
    for (let state in assignment) {
      this.map.activeColor = assignment[state];
      this.map.colorState(state);
    }
  }

  updateAssignment(variable, value) {
    this.selector.select('.assigned-value').text(`Assigned ${colorNames[value]} to ${variable}`);
  }

  //Palette is unnecessary for the small maps
  hidePalette() {
    this.selector.select('.palette').remove();
  }

  removeClick() {
    this.selector.selectAll('.clickable').classed('clickable', false);
  }

  highlightState(state) {
    if (state) {
      this.selector.select(`#${state}`).style('stroke', 'black').style('stroke-width', '2px');
    }
  }
}

class BacktrackingDiagram {
  constructor(selector, h, w) {
    this.selector = selector;
    this.h = h;
    this.w = w;
  }

  init(svgElement, heuristics) {
    this.svgElement = svgElement;
    //Map coloring of Australia; the order of the variables and of the colors
    //is random, so that restarts show different searches when ties are possible
    const neighbors = parseNeighbors('SA: WA NT Q NSW V; NT: WA Q; NSW: Q V; T: ');
    const variables = shuffleArray(Object.keys(neighbors));
    let domains = {};
    for (const v of variables) {
      domains[v] = shuffleArray(Object.keys(colorNames));
    }
    const csp = new CSP(variables, domains, neighbors, differentValuesConstraint);
    this.frames = traceBacktracking(csp, heuristics);
    //The small maps draw the assignment through the problem of the map coloring diagram
    this.problem = new mapColoringProblem(variables, domains, neighbors,
      (A, a, B, b) => a == 'nc' || b == 'nc' || a != b);
    this.variables = variables;
    this.selector.select('.total').text(this.frames[this.frames.length - 1].assignments);
    this.addAssignmentTable();
    let ac = new AnimationController({
      selector: '#backtrackingAC',
      min: 0,
      max: this.frames.length - 1,
      renderer: (n) => this.loadFrame(n)
    });
    ac.renderFirst();
  }

  addNewMap(assignment) {
    let mapElement = this.selector.select('.maps').append('div').attr('class', 'map');
    mapElement.node().appendChild(this.svgElement.cloneNode(true));
    mapElement.select('svg').attr('viewBox', "-0.4 -0.4 300 300")
      .attr('width', 160)
      .attr('height', 250);
    let map = new SmallAustraliMap(mapElement, this.h, this.w);
    this.problem.assignment = assignment;
    map.init(this.problem);
    return map;
  }

  addAssignmentTable() {
    this.selector.select('.assign-table').html('');
    let table = this.selector.select('.assign-table')
      .append('table')
      .attr('class', 'assignment-table');
    this.tableHeading = table.append('thead').append('tr').selectAll('th')
      .data(this.variables)
      .enter()
      .append('th')
      .style('width', '160px')
      .text(d => d);
    let rows = table.append('tbody').selectAll('tr')
      .data(Object.keys(colorNames))
      .enter()
      .append('tr');
    this.tableCells = rows.selectAll('td')
      .data(value => this.variables.map(variable => ({
        variable: variable,
        value: value
      })))
      .enter()
      .append('td');
  }

  updateAssignmentTable(frame) {
    let assignment = {};
    for (const [variable, value] of frame.assignment) {
      assignment[variable] = value;
    }
    this.tableCells
      .classed('assigned-cell', d => assignment[d.variable] == d.value)
      .text(d => frame.domains[d.variable].includes(d.value) ? colorNames[d.value] : '')
      .style('background-color', d => frame.domains[d.variable].length == 0 ? 'hsla(7, 100%, 80%, 1)' : null);
    this.tableHeading
      .style('background-color', null)
      .filter(d => d == frame.variable)
      .style('background-color', 'hsl(44, 100%, 50%)');
  }

  message(frame) {
    if (frame.solved) {
      return `Solution found with ${frame.assignments} assignments.`;
    }
    if (frame.backtrack) {
      return `No value left for ${frame.variable}: go back and try the next value of the previous variable.`;
    }
    if (frame.variable === undefined) {
      return 'No variable is assigned yet.';
    }
    let text = `Assigned ${colorNames[frame.value]} to ${frame.variable}.`;
    if (frame.wipeout) {
      let empty = this.variables.filter(v => frame.domains[v].length == 0);
      text += ` Forward checking leaves no value for ${empty.join(', ')}: try the next value.`;
    }
    return text;
  }

  //Given a frame, load it into the diagram.
  loadFrame(frameIndex) {
    let frame = this.frames[frameIndex];
    this.selector.selectAll('.map').remove();
    let assignment = {};
    for (const v of this.variables) {
      assignment[v] = this.problem.noAssignment;
    }
    //One map for each level of the search tree
    let map = this.addNewMap(assignment);
    map.color(assignment);
    for (let i = 0; i < frame.assignment.length; i++) {
      if (i > 0) {
        map = this.addNewMap(assignment);
      }
      let [variable, value] = frame.assignment[i];
      assignment[variable] = value;
      map.updateAssignment(variable, value);
      map.color(assignment);
    }
    if (!frame.backtrack) {
      map.highlightState(frame.variable);
    }
    this.selector.select('.counter').text(frame.assignments);
    this.selector.select('.message')
      .style('color', frame.solved ? 'green' : (frame.backtrack || frame.wipeout) ? 'red' : null)
      .text(this.message(frame));
    this.updateAssignmentTable(frame);
  }
}

$(document).ready(function() {
  var backtrackingDiagram = new BacktrackingDiagram(d3.select('#backtracking'), 500, 500);

  function init() {
    //Load external SVG async
    d3.xml('../third-party/australia.svg', (xml) => {
      backtrackingDiagram.init(xml.documentElement, {
        mrv: d3.select('#mrvOption').property('checked'),
        degree: d3.select('#degreeOption').property('checked'),
        lcv: d3.select('#lcvOption').property('checked'),
        fc: d3.select('#fcOption').property('checked')
      });
    });
  }

  d3.selectAll('#mrvOption, #degreeOption, #lcvOption, #fcOption').on('change', init);
  $('#backtracking .restart-button').click(init);
  init();
});
