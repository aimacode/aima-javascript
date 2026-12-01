# How to contribute to aima-javascript

The visualizations have their own guide in [the wiki](https://github.com/aimacode/aima-javascript/wiki/How-to-Contribute); for the library of algorithms in `aima/`:

1. Pick an [open issue](https://github.com/aimacode/aima-javascript/issues), or a row of the [index of algorithms](README.md#index-of-algorithms) whose Code or Tests cell is missing.
2. Follow the pseudocode of the book, which is in [aima-pseudocode](https://github.com/aimacode/aima-pseudocode), and the style of the code around it in `aima/`.
3. Fork the repository, add the code and a test of it under `aima/test/`, run the tests with `npm test` (Node 22, after `git submodule update --init` for the datasets of aima-data), and open a pull request (one change per pull request).
