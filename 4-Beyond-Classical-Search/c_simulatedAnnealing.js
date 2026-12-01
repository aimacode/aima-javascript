$(document).ready(function() {

  //Wrapper class for the diagram
  class SimulatedAnnealingDiagram extends HillWorld {
    constructor(selector, h, w, sliderSelector) {
      super(selector, h, w);
      this.sliderElement = $(sliderSelector);
    }

    init(delay, k) {
      this.delay = delay;
      this.initial = this.hillClimber.getCurrentState();
      this.simulatedAnnealing = new SimulatedAnnealing(this.hill, this.initial, k);
      this.colorScale = d3.scaleLinear().domain([0, 50]).range([70, 30]).clamp(true);
      this.showAllStates();
      this.bindListeners();
      this.paintGlobalMaxima();
      this.showTemperature(100);
      this.sliderElement.val(100);
      this.startAnnealing();
    }

    showAllStates() {
      this.hillDiagram.svgRects.transition()
        .duration(200)
        .style('opacity', 1);
    }

    paintGlobalMaxima() {
      this.hillDiagram.svgRects.classed('hill-maxima', (d) => d.maxima);
    }

    teleportRobot(currentState) {
      let robotLocation = currentState;
      let robotStateValue = this.hill.getStates()[currentState];
      this.hillClimberDiagram.robot
        .attr('x', this.hillClimberDiagram.xScale(robotLocation) - this.hillClimberDiagram.xOffset)
        .attr('y', this.h - this.hillClimberDiagram.yScale(robotStateValue) - this.hillClimberDiagram.yOffset);
    }

    updateAnnealRegion(currentState) {
      this.hillDiagram.svgRects.classed('hill-anneal-current-state', d => d.state == currentState);
    }

    showTemperature(t) {
      this.svgTemp = this.hillDiagram.svg.append('text')
        .attr('x', this.w - 180)
        .attr('y', this.h - 470)
        //Displaying temperature with 2 digit precision
        .text(`Temperature : ${Math.round(t*100)/100}`);
    }

    updateTemperature(t) {
      this.svgTemp.text(`Temperature : ${Math.round(t*100)/100}`);
    }

    nextMove(temp) {
      let nextNode = this.simulatedAnnealing.anneal(temp);
      if (nextNode.temp <= 0) {
        this.updateTemperature(0);
        return false;
      } else {
        let nextState = nextNode.state;
        this.hillClimber.changeState(nextState);
        this.teleportRobot(nextState);
        this.updateAnnealRegion(nextState);
        return true;
      }
    }

    startAnnealing() {
      //Stop annealing if already running.
      this.stopAnnealing();
      this.annealIntervalFunction = setInterval(() => {
        if (!this.nextMove(this.sliderElement.val())) {
          this.stopAnnealing();
        }
      }, this.delay);
    }

    stopAnnealing() {
      clearInterval(this.annealIntervalFunction, this.delay);
    }

    destroy() {
      this.stopAnnealing();
    }

    bindListeners() {
      this.sliderElement.mouseup(() => {
        if (this.sliderElement.val() > 0) {
          this.startAnnealing();
        }
      });
      this.sliderElement.mousemove(() => {
        this.updateTemperature(this.sliderElement.val())
      })
    }
  }

  var simulatedAnnealingDiagram;

  function init() {
    simulatedAnnealingDiagram = new SimulatedAnnealingDiagram('#annealingCanvas', 500, 1000, '#tempSelector');

    let delay = 20;

    let k = 0.3;
    simulatedAnnealingDiagram.init(delay, k);
  };

  function restart() {
    simulatedAnnealingDiagram.destroy();
    init();
  }

  init();
  $('#annealingRestart').click(restart);
});

//Diagram of the probability of accepting a move, as a function of the temperature
$(document).ready(function() {

  class AcceptanceDiagram extends HillWorld {
    constructor(selector, h, w, sliderSelector, k) {
      super(selector, h, w);
      this.slider = $(sliderSelector);
      this.annealing = new SimulatedAnnealing(this.hill, this.hillClimber.getCurrentState(), k);
      this.color = d3.scaleLinear()
        .domain([0, 1])
        .range(['hsl(217, 30%, 92%)', 'hsl(217, 80%, 40%)']);
      this.hillDiagram.svgRects.style('opacity', 1);
      this.svgTemp = this.svg.append('text')
        .attr('x', this.w - 180)
        .attr('y', 30);
      this.renderProbabilities(150);
      this.svg.on('mousedown', () => {
        let state = Math.floor(this.hillDiagram.xScale.invert(d3.mouse(this.svg.node())[0]));
        if (state >= 0 && state < this.hill.getStates().length) {
          this.annealing.current = state;
          this.hillClimber.changeState(state);
          this.hillClimberDiagram.move(state);
          this.update();
        }
      });
      this.slider.off('input change').on('input change', () => this.update());
      this.update();
    }

    //Bars of the acceptance probability of every state, under the hill
    renderProbabilities(ph) {
      let padding = this.hillDiagram.padding;
      let xScale = this.hillDiagram.xScale;
      this.pScale = d3.scaleLinear().domain([0, 1]).range([ph - 10, 10]);
      this.svgProbabilities = d3.select(this.svg.node().parentNode)
        .append('svg')
        .attr('height', ph)
        .attr('width', this.w);
      for (let p of [0, 1]) {
        this.svgProbabilities.append('line')
          .attr('x1', padding)
          .attr('x2', this.w - padding)
          .attr('y1', this.pScale(p))
          .attr('y2', this.pScale(p))
          .style('stroke', 'hsl(0, 0%, 70%)');
        this.svgProbabilities.append('text')
          .attr('x', 2)
          .attr('y', this.pScale(p) + 4)
          .text(p);
      }
      this.probabilityRects = this.svgProbabilities.selectAll('rect')
        .data(this.hillDiagram.hillData)
        .enter()
        .append('rect')
        .attr('x', d => xScale(d.state))
        .attr('width', this.hillDiagram.blockWidth);
    }

    update() {
      let t = this.slider.val();
      let current = this.annealing.current;
      let p = d => this.annealing.acceptanceProbability(d.state, t);
      let fill = d => (d.state == current) ? 'hsl(303, 100%, 50%)' : this.color(p(d));
      this.hillDiagram.svgRects.style('fill', fill);
      this.probabilityRects
        .attr('y', d => this.pScale(p(d)))
        .attr('height', d => this.pScale(0) - this.pScale(p(d)))
        .style('fill', fill);
      this.svgTemp.text(`Temperature : ${Math.round(t * 100) / 100}`);
    }
  }

  function init() {
    new AcceptanceDiagram('#acceptanceCanvas', 500, 1000, '#acceptanceTempSelector', 0.3);
  }
  init();
  $('#acceptanceRestart').click(init);
});
