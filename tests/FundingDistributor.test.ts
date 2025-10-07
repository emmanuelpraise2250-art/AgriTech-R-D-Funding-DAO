import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PROPOSAL = 101;
const ERR_INVALID_MILESTONE = 102;
const ERR_INVALID_AMOUNT = 103;
const ERR_INVALID_TRANCHE = 104;
const ERR_MILESTONE_NOT_VERIFIED = 105;
const ERR_FUNDS_INSUFFICIENT = 106;
const ERR_PROPOSAL_NOT_FOUND = 107;
const ERR_ALREADY_FUNDED = 108;
const ERR_INVALID_ORACLE = 109;
const ERR_INVALID_RECIPIENT = 110;
const ERR_INVALID_TIMESTAMP = 111;
const ERR_PROPOSAL_EXPIRED = 112;
const ERR_MAX_TRANCHES_EXCEEDED = 113;
const ERR_INVALID_PERCENTAGE = 114;
const ERR_TRANCHE_ALREADY_RELEASED = 115;
const ERR_ORACLE_NOT_VERIFIED = 116;
const ERR_INVALID_DESCRIPTION = 117;
const ERR_INVALID_STATUS = 118;
const ERR_MAX_PROPOSALS_EXCEEDED = 119;
const ERR_INVALID_FEE = 120;

interface FundedProposal {
  proposalId: number;
  totalAmount: number;
  tranches: number;
  releasedTranches: number;
  recipient: string;
  timestamp: number;
  status: boolean;
  description: string;
}

interface Milestone {
  amount: number;
  percentage: number;
  verified: boolean;
  oracleProof: string | null;
  releaseTimestamp: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class FundingDistributorMock {
  state: {
    nextFundingId: number;
    maxProposals: number;
    distributionFee: number;
    oracleContract: string | null;
    treasuryContract: string | null;
    fundedProposals: Map<number, FundedProposal>;
    milestones: Map<string, Milestone>;
    proposalTranches: Map<number, number>;
  } = {
    nextFundingId: 0,
    maxProposals: 500,
    distributionFee: 500,
    oracleContract: null,
    treasuryContract: null,
    fundedProposals: new Map(),
    milestones: new Map(),
    proposalTranches: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string }> = [];
  contractCalls: Array<{ contract: string; method: string; args: any[] }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextFundingId: 0,
      maxProposals: 500,
      distributionFee: 500,
      oracleContract: null,
      treasuryContract: null,
      fundedProposals: new Map(),
      milestones: new Map(),
      proposalTranches: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
    this.contractCalls = [];
  }

  setOracleContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.oracleContract !== null) {
      return { ok: false, value: false };
    }
    this.state.oracleContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setTreasuryContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.treasuryContract !== null) {
      return { ok: false, value: false };
    }
    this.state.treasuryContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setDistributionFee(newFee: number): Result<boolean> {
    if (newFee < 0) return { ok: false, value: false };
    if (!this.state.oracleContract) return { ok: false, value: false };
    this.state.distributionFee = newFee;
    return { ok: true, value: true };
  }

  fundProposal(
    proposalId: number,
    totalAmount: number,
    tranches: number,
    recipient: string,
    description: string
  ): Result<number> {
    if (this.state.nextFundingId >= this.state.maxProposals) return { ok: false, value: ERR_MAX_PROPOSALS_EXCEEDED };
    if (proposalId <= 0) return { ok: false, value: ERR_INVALID_PROPOSAL };
    if (totalAmount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (tranches <= 0) return { ok: false, value: ERR_INVALID_TRANCHE };
    if (recipient === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_RECIPIENT };
    if (!description || description.length > 200) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (this.state.fundedProposals.has(this.state.nextFundingId)) return { ok: false, value: ERR_ALREADY_FUNDED };
    if (!this.state.treasuryContract) return { ok: false, value: ERR_NOT_AUTHORIZED };

    this.contractCalls.push({ contract: this.state.treasuryContract, method: "transfer-funds", args: [totalAmount, this.caller] });

    const id = this.state.nextFundingId;
    const proposal: FundedProposal = {
      proposalId,
      totalAmount,
      tranches,
      releasedTranches: 0,
      recipient,
      timestamp: this.blockHeight,
      status: true,
      description,
    };
    this.state.fundedProposals.set(id, proposal);
    this.state.proposalTranches.set(proposalId, tranches);
    this.state.nextFundingId++;
    return { ok: true, value: id };
  }

  setMilestone(
    fundingId: number,
    tranche: number,
    amount: number,
    percentage: number
  ): Result<boolean> {
    const proposal = this.state.fundedProposals.get(fundingId);
    if (!proposal) return { ok: false, value: false };
    if (proposal.recipient !== this.caller) return { ok: false, value: false };
    if (amount <= 0) return { ok: false, value: false };
    if (percentage <= 0 || percentage > 100) return { ok: false, value: false };
    if (tranche <= 0 || tranche > proposal.tranches) return { ok: false, value: false };

    const key = `${fundingId}-${tranche}`;
    this.state.milestones.set(key, {
      amount,
      percentage,
      verified: false,
      oracleProof: null,
      releaseTimestamp: 0,
    });
    return { ok: true, value: true };
  }

  verifyMilestone(
    fundingId: number,
    tranche: number,
    proof: string
  ): Result<boolean> {
    const key = `${fundingId}-${tranche}`;
    const milestone = this.state.milestones.get(key);
    if (!milestone) return { ok: false, value: false };
    if (!this.state.oracleContract) return { ok: false, value: false };
    if (proof.length > 100) return { ok: false, value: false };
    if (milestone.verified) return { ok: false, value: false };

    this.state.milestones.set(key, { ...milestone, verified: true, oracleProof: proof, releaseTimestamp: this.blockHeight });
    return { ok: true, value: true };
  }

  releaseTranche(
    fundingId: number,
    tranche: number
  ): Result<boolean> {
    const proposal = this.state.fundedProposals.get(fundingId);
    if (!proposal) return { ok: false, value: false };
    const key = `${fundingId}-${tranche}`;
    const milestone = this.state.milestones.get(key);
    if (!milestone) return { ok: false, value: false };
    if (this.caller !== proposal.recipient) return { ok: false, value: false };
    if (!milestone.verified) return { ok: false, value: false };
    if (milestone.releaseTimestamp > 0) return { ok: false, value: false };

    this.stxTransfers.push({ amount: milestone.amount, from: this.caller, to: proposal.recipient });
    this.state.fundedProposals.set(fundingId, { ...proposal, releasedTranches: proposal.releasedTranches + 1 });
    return { ok: true, value: true };
  }

  getFundingCount(): Result<number> {
    return { ok: true, value: this.state.nextFundingId };
  }
}

describe("FundingDistributor", () => {
  let contract: FundingDistributorMock;

  beforeEach(() => {
    contract = new FundingDistributorMock();
    contract.reset();
  });

  it("funds a proposal successfully", () => {
    contract.setTreasuryContract("ST2TEST");
    const result = contract.fundProposal(1, 1000, 3, "ST3RECIP", "Test Description");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const proposal = contract.state.fundedProposals.get(0);
    expect(proposal?.proposalId).toBe(1);
    expect(proposal?.totalAmount).toBe(1000);
    expect(proposal?.tranches).toBe(3);
    expect(proposal?.recipient).toBe("ST3RECIP");
    expect(proposal?.description).toBe("Test Description");
    expect(contract.contractCalls).toEqual([{ contract: "ST2TEST", method: "transfer-funds", args: [1000, "ST1TEST"] }]);
  });

  it("rejects funding without treasury contract", () => {
    const result = contract.fundProposal(1, 1000, 3, "ST3RECIP", "Test Description");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects invalid proposal id", () => {
    contract.setTreasuryContract("ST2TEST");
    const result = contract.fundProposal(0, 1000, 3, "ST3RECIP", "Test Description");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROPOSAL);
  });

  it("sets milestone successfully", () => {
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST1TEST", "Test Description");
    const result = contract.setMilestone(0, 1, 300, 30);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const key = "0-1";
    const milestone = contract.state.milestones.get(key);
    expect(milestone?.amount).toBe(300);
    expect(milestone?.percentage).toBe(30);
    expect(milestone?.verified).toBe(false);
  });

  it("rejects milestone set by non-recipient", () => {
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST3RECIP", "Test Description");
    const result = contract.setMilestone(0, 1, 300, 30);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("verifies milestone successfully", () => {
    contract.setOracleContract("ST4ORACLE");
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST1TEST", "Test Description");
    contract.setMilestone(0, 1, 300, 30);
    const result = contract.verifyMilestone(0, 1, "Proof123");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const key = "0-1";
    const milestone = contract.state.milestones.get(key);
    expect(milestone?.verified).toBe(true);
    expect(milestone?.oracleProof).toBe("Proof123");
    expect(milestone?.releaseTimestamp).toBe(0);
  });

  it("rejects verification without oracle", () => {
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST1TEST", "Test Description");
    contract.setMilestone(0, 1, 300, 30);
    const result = contract.verifyMilestone(0, 1, "Proof123");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("releases tranche successfully", () => {
    contract.setOracleContract("ST4ORACLE");
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST3RECIP", "Test Description");
    contract.caller = "ST3RECIP";
    contract.setMilestone(0, 1, 300, 30);
    contract.verifyMilestone(0, 1, "Proof123");
    const result = contract.releaseTranche(0, 1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const proposal = contract.state.fundedProposals.get(0);
    expect(proposal?.releasedTranches).toBe(1);
    expect(contract.stxTransfers).toEqual([{ amount: 300, from: "ST3RECIP", to: "ST3RECIP" }]);
  });

  it("rejects release without verification", () => {
    contract.setOracleContract("ST4ORACLE");
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST1TEST", "Test Description");
    contract.setMilestone(0, 1, 300, 30);
    const result = contract.releaseTranche(0, 1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets distribution fee successfully", () => {
    contract.setOracleContract("ST4ORACLE");
    const result = contract.setDistributionFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.distributionFee).toBe(1000);
  });

  it("rejects invalid distribution fee", () => {
    contract.setOracleContract("ST4ORACLE");
    const result = contract.setDistributionFee(-1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("returns correct funding count", () => {
    contract.setTreasuryContract("ST2TEST");
    contract.fundProposal(1, 1000, 3, "ST3RECIP", "Desc1");
    contract.fundProposal(2, 2000, 4, "ST3RECIP", "Desc2");
    const result = contract.getFundingCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("rejects funding with max proposals exceeded", () => {
    contract.setTreasuryContract("ST2TEST");
    contract.state.maxProposals = 1;
    contract.fundProposal(1, 1000, 3, "ST3RECIP", "Desc1");
    const result = contract.fundProposal(2, 2000, 4, "ST3RECIP", "Desc2");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_PROPOSALS_EXCEEDED);
  });

  it("sets oracle contract successfully", () => {
    const result = contract.setOracleContract("ST4ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oracleContract).toBe("ST4ORACLE");
  });

  it("rejects invalid oracle contract", () => {
    const result = contract.setOracleContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
});