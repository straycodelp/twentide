# JSON Canonicalization Scheme test vectors

- `input/` and `output/`: the test data of the reference implementations,
  [cyberphone/json-canonicalization](https://github.com/cyberphone/json-canonicalization) (`testdata/`),
  Copyright 2018 Anders Rundgren, Apache License 2.0 (`LICENSE`).
- `numbers.csv`: the number serialization samples of
  [RFC 8785, Appendix B](https://www.rfc-editor.org/rfc/rfc8785#appendix-B): IEEE 754 bits in hexadecimal, then
  the expected JSON text; an empty expectation means the value must be refused (NaN, Infinity).
