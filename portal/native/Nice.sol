// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Reference semantics for the tiny event-only runtime in ethereum.mjs.
/// No owner, fees, upgrades or privileged writers. Duplicate submissions are valid.
contract Nice {
    event Committed(address indexed publisher, bytes32 high, bytes32 low);

    function commit(bytes32 high, bytes32 low) external {
        require(msg.data.length == 68 && (high != 0 || low != 0));
        emit Committed(msg.sender, high, low);
    }
}
