/** Why a reader refuses the bytes it was given. */
export type FormatProblem =
  /** The magic number is not the one of the file asked for. */
  | 'not-this-format'
  /** The format version is one this reader does not know. */
  | 'unsupported-version'
  /** The file is of a Travel Mode other than the one asked for, or of none. */
  | 'other-travel-mode'
  /** The file is shorter or longer than its header says. */
  | 'wrong-length'
  /** A section holds what the layout forbids: an index out of range, an order broken. */
  | 'broken-structure';

/**
 * A graph or a matrix file that cannot be read. A city version whose file is
 * refused is not loaded at all: nothing is repaired and nothing is guessed.
 */
export class RoutingFormatError extends Error {
  readonly problem: FormatProblem;

  constructor(problem: FormatProblem, message: string) {
    super(message);
    this.name = 'RoutingFormatError';
    this.problem = problem;
  }
}
