# Statistics for Cybersecurity

Interactive homework assignments for the  
Statistics for Cybersecurity course.

Academic Year 2026/2027

## Website

https://apulcini03.github.io/statistics-homework/

## Homework 1.1 — Elliptic Curve Cryptography

Private Key to Public Key generation using  
elliptic-curve scalar multiplication.

Toy curve: y² = x³ + 7 (mod 17)

Base point: G = (1, 5)

### Features

- Interactive public key generator
- Step-by-step scalar multiplication
- Animated elliptic curve visualization
- Coordinate frequency distributions
- Uniformity and periodicity analysis
- Binary digit distribution
- Input-output correlation analysis
- Avalanche-like behaviour experiment

[Open Homework 1.1](https://apulcini03.github.io/statistics-homework/homework-01/)

## Homework 1.2 — Ethereum Wallet Pipeline

Explore the cryptographic pipeline from  
a BIP-39 mnemonic to a checksummed Ethereum address.

### Features

- BIP-39 mnemonic-to-seed derivation
- BIP-32 and BIP-44 hierarchical key derivation
- secp256k1 public-key generation
- Ethereum address derivation with Keccak-256
- EIP-55 checksum encoding
- Multiple HD wallet address derivation
- Statistical analysis of address bits
- Hamming distance analysis
- Keccak-256, SHA3-256 and SHA-512 comparison
- Keccak-256 avalanche effect experiment
- Theoretical background and historical timeline

[Open Homework 1.2](https://apulcini03.github.io/statistics-homework/homework-02/)

## Homework 2 — ECC vs Caesar Cipher & Cryptanalysis

Compare an ECC-based hybrid encryption scheme with the classical Caesar cipher, focusing on encryption, decryption, key spaces and cryptanalytic attacks.

The ECC experiment uses the secp256k1 elliptic curve with an intentionally restricted private-key space.

### Features

- ECC encryption and decryption using ECDH, HKDF-SHA256 and AES-256-GCM
- Caesar cipher encryption and decryption
- Comparison of cryptographic procedures and key spaces
- Statistical cryptanalysis using English letter frequencies
- Automatic Caesar key recovery using chi-squared scoring
- Analysis of key-recovery effectiveness across different ciphertext lengths
- Exhaustive private-key search against restricted ECC keys
- Decryption using the recovered ECC private key
- Comparison of statistical and exhaustive attacks
- Discussion of cryptographic security limitations

[Open Homework 2](https://apulcini03.github.io/statistics-homework/homework-03/)

## Homework 3 — Stochastic Penetration Processes

Model the penetration process of multiple attackers across a sequence of systems using stochastic processes with independent and identically distributed increments.

Study the behavior of total, average and normalized penetration scores through Bernoulli and Rademacher models.

### Features

- Interactive Bernoulli and Rademacher simulations
- Configurable number of systems, attackers and success probability
- Visualization of cumulative attacker trajectories
- Total, average and normalized score distributions
- Law of Large Numbers and convergence in probability
- Empirical comparison with Chebyshev's inequality
- Central Limit Theorem and standard normal approximation
- Empirical and theoretical variance scaling analysis
- Experiments with increasing system sizes and attacker populations
- Aggregate penetration-score analysis and statistical interpretation

[Open Homework 3](https://apulcini03.github.io/statistics-homework/homework-04/)

## Homework 4 — Welford & Sampling Statistics

Derive and implement Welford's recurrence formulas
for the running mean, sum of squared deviations
and unbiased sample variance.

Apply the algorithm to stochastic penetration
scores and investigate the sampling distributions
of mean and variance estimators.

### Features

- Mathematical derivation of Welford's recurrences
- Three-line core implementation
- Interactive step-by-step algorithm demonstration
- Verification against direct computation
- Discrete uniform penetration scores from 0 to 10
- Simulation of multiple hackers and systems
- Online calculation of sample means and variances
- Sampling distributions of the two estimators
- Empirical comparison with population parameters
- Analysis of estimator variability for increasing n
- Comparison with theoretical sampling variability
- Interpretation for inferential statistics

[Open Homework 4](https://apulcini03.github.io/statistics-homework/homework-05/)



## Homework 5 — Riemann, Lebesgue & Normal CDF

Explore two practical exercises: approximate definite integrals using domain and value-range partitions, and compute the standard normal CDF numerically.

### Features

- Left, right and midpoint Riemann sums
- Lebesgue-inspired lower, upper and mid-level approximations with estimated preimage measures
- Seven functions, including explicit numerical treatment of the improper integral of 1/sqrt(x)
- Accuracy, convergence and computational-cost comparisons
- Constructed rational and irrational sampling for Dirichlet's function
- Exact fraction reduction and denominator-based visualization for Thomae's function
- Composite trapezoidal and Simpson rules, and the error-function power series
- Separate comparisons with NIST and independent erfc reference values
- Repeated benchmarks with warm-up, median, minimum and maximum times
- Tail accuracy, survival probabilities and floating-point limitations

[Open Homework 5](https://apulcini03.github.io/statistics-homework/homework-06/)

## Homework 6 — Statistical Independence

Explore independence and association between two categorical variables through editable paired observations and four synthetic illustrative scenarios.

### Features

- Editable bivariate datasets and programmatically constructed contingency tables
- Joint, marginal and conditional frequencies in both directions
- Expected frequencies under independence and expected-count diagnostics
- Pearson's Chi-square statistic, cell contributions and stable asymptotic p-values
- Cramér's V as a descriptive measure of sample association
- Configurable significance level with explicit approximation and applicability warnings
- Computed comparison of four synthetic scenarios and statistical interpretation
- Distinction between empirical and population independence, association and causality

[Open Homework 6](https://apulcini03.github.io/statistics-homework/homework-07/)

## Homework 7 — Modes of Convergence & Bayesian Inference

Explore convergence of random variables and sampling means, then use conditional probability and Bayes' theorem to update uncertainty about events and an unknown Bernoulli parameter.

### Features

- Convergence in probability, almost surely, in mean square (L²) and in distribution
- Three seeded Monte Carlo models illustrating convergence implications and their limits
- WLLN, SLLN and CLT experiments with Bernoulli and Uniform observations
- Square-root scaling, standard errors and independent versus perfectly dependent observations
- Conditional probability and binary Bayes calculators, including undefined cases
- Synthetic diagnostic example and a prior/posterior probability curve
- Prior, likelihood and posterior through conjugate Beta-Bernoulli inference
- Comparative synthetic scenarios and sensitivity to prior choice and data size
- Scientific interpretation, conclusions, numerical safeguards and finite-simulation limitations

[Open Homework 7](https://apulcini03.github.io/statistics-homework/homework-08/)

## Homework 8 — Correlation & Linear Regression

Explore linear association in customizable bivariate datasets, fit ordinary least squares regressions in both directions, and distinguish uncorrelation from independence.

### Features

- Editable paired numeric datasets, validation and descriptive statistics
- Pearson correlation with direction, magnitude and undefined cases
- OLS regression of Y on X and X on Y, with coefficient derivation
- Predictions, vertical and horizontal residuals, SSE and R²
- Shared scatter plot comparing both fitted lines and optional residuals
- Correlation–regression identity, geometric mean as |r| and recovery of Pearson's sign
- Synthetic examples of positive, negative and zero linear correlation
- Proof that independence implies uncorrelation under finite second moments
- Nonlinear counterexample Y = X² and distinction between population and sample
- Scientific conclusions, causal limitations and floating-point safeguards

[Open Homework 8](homework-09/)

## Homework 9 — Poisson Processes & Quadratic Regression

Simulate Poisson event arrivals and compare their empirical distributions with theory, then extend OLS from a line to a parabola and examine the conditions linking R² and Pearson correlation.

### Exercise 1 — Poisson Process

- Seeded homogeneous Poisson counting trajectories N(t), rate controls and count statistics
- Complete exponential interarrival samples and fixed-order Gamma/Erlang arrival samples
- Theoretical definitions and proofs of the exponential and Gamma/Erlang laws
- Normalized density histograms, theoretical densities, right-continuous ECDFs and theoretical CDFs
- Descriptive ECDF–CDF distance D, with explicit censoring and shape-rate conventions
- Reproducible comparative experiments across rates, sample sizes and arrival indices

### Exercise 1.B — Cauchy–Schwarz Inequality

- Mathematical proof from a nonnegative squared norm, including zero vectors and equality conditions
- Centered-vector derivation of Pearson correlation normalization and perfect affine relationships
- Connection with linear OLS R² and distinction from quadratic regression
- Optional Hölder generalization with a finite-sum proof using Young's inequality

### Exercise 2 — Quadratic Regression

- Editable paired numeric datasets and OLS coefficients a, b, c for Ŷ = a + bX + cX²
- Normal-equation derivation and a centered/scaled Householder QR solver with column pivoting
- Linear OLS reference, predictions, vertical residuals and a shared curve comparison
- SSE, SST, SSR and R², with Pearson correlation and numerical identity verification
- Conditions for R²_linear = Corr(X,Y)² and R²_quadratic = Corr(Y,Ŷ)²
- Nested-model improvement and equality when the quadratic term adds no SSE reduction
- Synthetic reference cases, degenerate fits, scientific conclusions and numerical limitations

Comparative runs support cancellation and atomic results, remain independent of the interactive experiments, and retain numerical tables when Chart.js is unavailable.

[Open Homework 9](homework-10/)

## Homework 10 — Stochastic Processes, Poisson Limit and Probability Inequalities

Compare exact-grid stochastic processes, explore the multinomial-to-Poisson limit, and apply distribution-free probability inequalities through reproducible experiments and mathematical proofs.

### Exercise 1 — Stochastic Processes

- Seeded Geometric Brownian Motion and Ornstein–Uhlenbeck trajectories using exact transitions
- Theoretical moments, empirical ensemble statistics, mean reversion, half-life and OU stationarity
- Paired comparisons using common random numbers, distinct from a shared continuous Brownian driver
- Trajectory charts, observation tables, cancellation, reset and independent experiment states

### Exercise 2 — Multinomial-to-Poisson Limit

- Joint rare-category limit proof with fixed rate parameters and binomial marginal limit
- Finite-n and limiting PMFs, marginal chart, joint probability tables and convergence comparisons
- Multinomial moments, covariance and independence justified by the joint limiting distribution

### Exercise 3 — Markov and Chebyshev Inequalities

- Indicator proofs, moment assumptions, zero variance and continuous-density extensions
- Analytic Bernoulli and exponential probabilities, raw and effective upper bounds
- Discrete equality examples, threshold comparisons and scientific conclusions with methodological limitations

All experiments retain numerical results without Chart.js and preserve complete valid results after errors or cancellation.

[Open Homework 10](https://apulcini03.github.io/statistics-homework/homework-11/)

## Project Structure

```text
statistics-homework/
├── homework-01/    # HW 1.1 — Elliptic Curve Cryptography
├── homework-02/    # HW 1.2 — Ethereum Wallet Pipeline
├── homework-03/    # HW 2 — ECC vs Caesar Cipher & Cryptanalysis
├── homework-04/    # HW 3 — Stochastic Penetration Processes
├── homework-05/    # HW 4 — Welford & Sampling Statistics
├── homework-06/    # HW 5 — Riemann, Lebesgue & Normal CDF
├── homework-07/    # HW 6 — Statistical Independence
├── homework-08/    # HW 7 — Modes of Convergence & Bayesian Inference
├── homework-09/    # HW 8 — Correlation & Linear Regression
├── homework-10/    # HW 9 — Poisson Processes & Quadratic Regression
├── homework-11/    # HW 10 — Stochastic Processes, Poisson Limit and Probability Inequalities
├── css/            # Shared styles
├── js/             # Homepage scripts
├── index.html      # Homepage
└── README.md       # Project documentation
```


