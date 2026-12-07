# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=sfp-info
NUCI_APP_TITLE:=NuCI app: SFP/QSFP Optical Transceiver Diagnostics
NUCI_APP_DEPENDS:=+ethtool-full +ucode-mod-math
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
