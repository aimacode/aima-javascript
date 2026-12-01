$(document).ready(function() {
  var w = 600,
    h = 350;
  var intervalFunction = null;

  function init() {
    var options = new DefaultOptions();
    options.nodes.next.fill = 'hsla(126, 100%, 69%, 1)';

    // The frontier drawn last, so that a step forward can be animated
    var previous = null;

    var drawState = function(n) {
      var step = n;
      var graph = new DefaultGraph();
      var graphProblem = new GraphProblem(graph.nodes, graph.edges, 'A', 'A');
      var graphAgent = new GraphAgent(graphProblem);

      var graphDrawAgent = new GraphDrawAgent(graphProblem, 'breadthFirstSearchCanvas', options, h, w);
      var queueDrawAgent = new QueueDrawAgent('fifoQueueCanvas', h, w, graphProblem, options);

      //Functions to detect when you hover over a node
      options.nodes.frontier.onMouseEnter = function() {
        let nodeKey = $(this).attr('nodeKey');
        graphDrawAgent.highlight(nodeKey);
        queueDrawAgent.highlight(nodeKey);
      };
      options.nodes.frontier.onMouseLeave = function() {
        let nodeKey = $(this).attr('nodeKey');
        graphDrawAgent.unhighlight(nodeKey);
        queueDrawAgent.unhighlight(nodeKey);
        
      };

      options.nodes.next.onMouseEnter = options.nodes.frontier.onMouseEnter;
      options.nodes.next.onMouseLeave = options.nodes.frontier.onMouseLeave;
      
      let nextNode = breadthFirstSearch(graphProblem);
      graphProblem.nodes[nextNode].state = "next";

      while (n--) {
        if (graphProblem.frontier.length > 0) {
          graphAgent.expand(nextNode);
          nextNode = breadthFirstSearch(graphProblem);
          graphProblem.nodes[nextNode].state = "next";
          //If frontier is still present, find the next node to be expanded so it
          //could be colored differently
          if (graphProblem.frontier.length > 0) {
            graphProblem.nextToExpand = breadthFirstSearch(graphProblem);
          } else {
            graphProblem.nextToExpand = null;
          }
        } else {
          break;
        }
      }

      graphDrawAgent.iterate();
      queueDrawAgent.iterate();
      if (previous != null && step == previous.n + 1) {
        queueDrawAgent.animateFrom(previous.frontier, previous.next, [-40, 0]);
      }
      previous = { n: step, frontier: graphProblem.frontier.slice(), next: graphProblem.nextToExpand };
    }

    let ac = new AnimationController({
      selector: '#bfsAC',
      min: 0,
      max: 15,
      renderer: drawState
    });
    ac.renderFirst();
  };

  $('#bfsRestartButton').click(init);
  $('#fifoWaiting').css('background-color', 'hsl(0,50%,75%)');
  $('#fifoNextNode').css('background-color', 'hsl(126, 100%, 69%)');
  init();
});
